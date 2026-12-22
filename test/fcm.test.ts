import { createVerify, generateKeyPairSync } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'
import { sendPush } from '../server/lib/fcm.ts'

afterEach(() => { vi.unstubAllGlobals() })

test('서비스 계정으로 서명해 토큰을 받고, 무효 기기는 지운다', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const sa = { project_id: 'p1', client_email: 'x@p1.iam', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }
  const sql: string[] = []
  const DB = { prepare: (s: string) => ({ bind: (...a: unknown[]) => ({ all: async () => ({ results: [{ token: 'good' }, { token: 'gone' }] }), run: async () => { sql.push(`${s}|${a}`) } }) }) }
  vi.stubGlobal('fetch', async (url: string, o: { body: any }) => {
    if (url.includes('oauth2')) {
      const [h, c, sig] = o.body.get('assertion').split('.')
      expect(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, sig, 'base64url')).toBe(true)
      return Response.json({ access_token: 't', expires_in: 3600 })
    }
    expect(url).toBe('https://fcm.googleapis.com/v1/projects/p1/messages:send')
    return new Response('{}', { status: JSON.parse(o.body).message.token === 'gone' ? 404 : 200 })
  })
  await sendPush({ DB, FCM_SERVICE_ACCOUNT: JSON.stringify(sa) } as any, [{ noti_id: 9, user_id: 1, title: 'a', body: 'b' }])
  expect(sql).toEqual(['DELETE FROM device_tokens WHERE token = ?|gone', 'UPDATE notifications SET push_status = ? WHERE noti_id = ?|SENT,9'])
})
