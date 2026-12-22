import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { ApiError, type AppEnv, type Ctx } from '../env.ts'
import { ipKey } from '../lib/auth.ts'
import { alertMin, BATTERY_OK } from '../lib/bankdevice.ts'
import { isBankApp, parseNoti } from '../lib/bankparse.ts'
import { sha256 } from '../lib/crypto.ts'
import { getSettings, one, run, waiter } from '../lib/db.ts'
import { CAPTURED, matchDeposit, unreadNoti } from '../lib/deposits.ts'
import { addMinutes, isDateTime, now } from '../lib/time.ts'
import { dateTime, int, optText, readBody, text } from '../lib/validate.ts'

/** 공기계 앱이 부르는 주소. 사람 로그인과 별개로 기기 토큰만 받는다. 요청 형식은 README 참고 */
export const bankpush = new Hono<AppEnv>()
bankpush.use('*', async (c, next) => { c.header('cache-control', 'no-store'); await next() })
bankpush.use('*', bodyLimit({ maxSize: 16 * 1024, onError: () => { throw new ApiError(413, '요청이 너무 큽니다.') } }))

async function limit(c: Ctx, key: string) {
  const r = await c.env.BANK_LIMITER?.limit({ key })
  if (r && !r.success) throw new ApiError(429, '요청이 너무 많습니다.')
}

/** 토큰 확인. 처음 연결한 폰의 고유값을 저장하고, 이후 다른 폰이 같은 토큰을 쓰면 거절한다 */
async function device(c: Ctx): Promise<number> {
  await limit(c, ipKey(c.req.header('cf-connecting-ip')))
  const h = c.req.header('authorization'), db = c.env.DB
  const d = h?.startsWith('Bearer ') ? await one<{ device_id: number }>(db, `SELECT device_id FROM bank_devices WHERE token_hash = ? AND status = 'ACTIVE'`, sha256(h.slice(7))) : null
  if (!d) throw new ApiError(401, '등록되지 않았거나 폐기된 기기입니다.')
  await limit(c, `device:${d.device_id}`)
  const id = c.req.header('x-device-id') ?? ''
  if (!/^[\w.:-]{8,200}$/.test(id)) throw new ApiError(400, '기기 고유값이 없습니다.')
  const fp = sha256(id)
  await db.prepare('UPDATE bank_devices SET device_fp = ? WHERE device_id = ? AND device_fp IS NULL').bind(fp, d.device_id).run()
  if (!(await one(db, 'SELECT 1 FROM bank_devices WHERE device_id = ? AND device_fp = ?', d.device_id, fp))) throw new ApiError(401, '다른 폰에 등록된 토큰입니다. 새 토큰을 발급해 주세요.')
  return d.device_id
}

bankpush.post('/ingest', async (c) => {
  const id = await device(c)
  const b = await readBody(c), db = c.env.DB, at = now()
  const key = text(b, 'dedup_key', '중복 방지 키', 200), pkg = text(b, 'package_name', '앱 이름', 150), raw = text(b, 'raw_text', '알림 내용', 2000)
  if (key.length < 8 || !/^[\w.]+$/.test(pkg)) throw new ApiError(400, '요청 형식이 올바르지 않습니다.')
  const posted = dateTime(b, 'posted_at', '알림')
  const dedup = sha256(key) // 키에 알림 문구가 섞여 있어도 원문을 지운 뒤 남지 않도록 해시로 저장
  const mode = (await getSettings(db)).BANK_PUSH_MODE ?? 'OFF'
  // 은행 앱이 아니면 원문을 남기지 않는다. 200으로 답해 앱이 대기열에서 지우게 한다
  if (mode === 'OFF' || !isBankApp(pkg)) return c.json({ ok: true, saved: false, duplicate: false })

  let p = null
  try { p = parseNoti(pkg, raw) } catch (e) { console.error('알림 읽기 오류', pkg, e instanceof Error ? e.name : '') }
  // 맞추는 중(SHADOW·LIVE)에 못 읽은 문구는 확인 필요로 둔다. 은행이 문구를 바꿨는데 모르고 지나가지 않게 한다
  const unread = !p && mode !== 'CAPTURE'
  const [res] = await run(c.env, waiter(c), [
    db.prepare(`INSERT INTO bank_deposits (device_id, dedup_key, package_name, raw_text, posted_at, direction, amount, depositor_name, trx_at, match_status, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (dedup_key) DO NOTHING`)
      .bind(id, dedup, pkg, raw, posted > at ? at : posted, p?.direction ?? 'UNKNOWN', p?.amount ?? null, p?.name?.slice(0, 50) ?? null, isDateTime(p?.trxAt) ? p!.trxAt : null,
        p?.direction === 'OUT' ? 'IGNORED' : unread ? 'UNMATCHED' : 'NEW', !p ? '읽지 못한 문구' : p.direction === 'OUT' ? '출금' : mode === 'CAPTURE' ? CAPTURED : null, at),
    ...(unread ? [unreadNoti(db, at)] : []),
    db.prepare('UPDATE bank_devices SET last_event_at = ? WHERE device_id = ?').bind(at, id),
  ])
  const saved = await one<{ deposit_id: number; note: string | null }>(db, 'SELECT deposit_id, note FROM bank_deposits WHERE dedup_key = ?', dedup)
  // 저장은 끝났으므로 맞추기가 실패해도 앱에는 성공으로 답한다. 5분 작업이 다시 맞춘다
  if (saved && saved.note === null) await matchDeposit(c.env, waiter(c), saved.deposit_id).catch((e) => console.error('입금 맞추기 오류', e))
  return c.json({ ok: true, saved: true, duplicate: !res.meta.changes })
})

bankpush.post('/heartbeat', async (c) => {
  const id = await device(c)
  const b = await readBody(c), db = c.env.DB, at = now(), s = await getSettings(db)
  const num = (k: string, label: string, max: number) => (b[k] === undefined || b[k] === null ? null : int(b, k, label, 0, max))
  const flag = (k: string) => (typeof b[k] === 'boolean' ? (b[k] ? 'Y' : 'N') : null)
  const selftest = b.selftest_ok_at ? dateTime(b, 'selftest_ok_at', '자가 점검') : null
  const battery = num('battery', '배터리', 100), charging = flag('charging'), listener = flag('listener')
  await db.prepare(`UPDATE bank_devices SET
      resumed_at = CASE WHEN last_beat_at IS NULL OR last_beat_at < ?2 OR (listener_yn = 'N' AND ?5 = 'Y') THEN ?1 ELSE resumed_at END,
      last_beat_at = ?1, battery = ?3, charging_yn = ?4, listener_yn = ?5, selftest_ok_at = COALESCE(?6, selftest_ok_at), queue_cnt = ?7, bank_noti_cnt = ?8, app_ver = ?9,
      alerted_at = CASE WHEN ?5 = 'N' THEN alerted_at END,
      battery_alerted_at = CASE WHEN ?4 = 'Y' OR ?3 >= ${BATTERY_OK} THEN NULL ELSE battery_alerted_at END
    WHERE device_id = ?10 AND status = 'ACTIVE'`)
    .bind(at, addMinutes(at, -alertMin(s)), battery, charging, listener, selftest, num('queue_cnt', '대기 건수', 1_000_000), num('bank_noti_cnt', '알림 수', 10_000), optText(b, 'app_ver', '앱 버전', 30), id).run()
  return c.json({ ok: true, mode: s.BANK_PUSH_MODE ?? 'OFF' })
})
