import type { Env } from '../env.ts'

export interface Noti { noti_id: number; user_id: number; title: string; body: string }
interface ServiceAccount { project_id: string; client_email: string; private_key: string }

let cached: { token: string; until: number; email: string } | null = null
const b64 = (s: string | ArrayBuffer) => Buffer.from(s as string).toString('base64url')

/** 서비스 계정 키로 서명한 JWT를 Google 접근 토큰으로 바꾼다 (약 1시간 재사용) */
async function accessToken(sa: ServiceAccount): Promise<string> {
  if (cached && cached.email === sa.client_email && cached.until > Date.now()) return cached.token
  const iat = Math.floor(Date.now() / 1000)
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claim = b64(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600,
  }))
  const der = Buffer.from(sa.private_key.replace(/-----[^-]+-----|\s/g, ''), 'base64')
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`))
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${b64(sig)}` }),
  })
  if (!res.ok) throw new Error(`FCM 토큰 발급 실패 ${res.status}`)
  const j = (await res.json()) as { access_token: string; expires_in: number }
  cached = { token: j.access_token, until: Date.now() + (j.expires_in - 300) * 1000, email: sa.client_email }
  return j.access_token
}

/** 저장된 알림을 푸시로 보낸다. 실패해도 알림함에는 남으므로 업무 처리는 되돌리지 않는다. */
export async function sendPush(env: Env, list: Noti[]): Promise<void> {
  if (!env.FCM_SERVICE_ACCOUNT || !list.length) return
  try {
    const sa = JSON.parse(env.FCM_SERVICE_ACCOUNT) as ServiceAccount
    const auth = await accessToken(sa)
    for (const n of list) {
      const { results } = await env.DB.prepare('SELECT token FROM device_tokens WHERE user_id = ?').bind(n.user_id).all<{ token: string }>()
      if (!results.length) continue
      let sent = false
      for (const { token } of results) {
        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
          method: 'POST',
          headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' },
          body: JSON.stringify({ message: { token, notification: { title: n.title, body: n.body }, android: { priority: 'HIGH' } } }),
        })
        if (res.ok) sent = true
        else if (res.status === 404) await env.DB.prepare('DELETE FROM device_tokens WHERE token = ?').bind(token).run() // 앱 삭제 등으로 무효
        else console.error('FCM 발송 실패', res.status)
      }
      await env.DB.prepare('UPDATE notifications SET push_status = ? WHERE noti_id = ?').bind(sent ? 'SENT' : 'FAIL', n.noti_id).run()
    }
  } catch (e) {
    console.error('FCM 오류', e instanceof Error ? e.message : e)
  }
}
