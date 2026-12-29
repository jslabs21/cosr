import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import worker, { app } from '../server/index.ts'
import { BANK_PARSERS } from '../server/lib/bankparse.ts'
import { decide } from '../server/lib/deposits.ts'
import { normName } from '../server/lib/depositwait.ts'
import type { OrderRow } from '../server/lib/orders.ts'
import { setNow, setup } from './helper.ts'

let t: Awaited<ReturnType<typeof setup>>
let a: string, b: string, staff: string, admin: string
let phone: string, seq = 0
const START = '2027-01-05 08:30:00'

beforeAll(async () => {
  setNow(START)
  // 시험용 은행. 실제 은행 규칙은 문구를 확보한 뒤 추가한다
  BANK_PARSERS['test.bank'] = (raw) => {
    const m = /^(입금|출금) ([\d,]+)원 (.+?)(?: 잔액.*)?$/.exec(raw)
    return m ? { direction: m[1] === '입금' ? 'IN' : 'OUT', amount: Number(m[2].replaceAll(',', '')), name: m[3], trxAt: null } : null
  }
  BANK_PARSERS['new.bank'] = null // 문구만 모으는 은행
  t = await setup()
  ;[a, b, staff, admin] = await Promise.all(['a@t.co', 'b@t.co', 'staff@t.co', 'admin@t.co'].map(t.login))
  await t.db.prepare(`UPDATE user_sessions SET expires_at = '2099-01-01 00:00:00'`).run()
})
afterAll(async () => { vi.useRealTimers(); await t.mf.dispose() })
beforeEach(async () => {
  setNow(START)
  await t.db.batch(['bank_deposits', 'bank_devices', 'slot_locks', 'pass_locks', 'refunds', 'bookings', 'passes', 'orders', 'notifications', 'audit_logs'].map((x) => t.db.prepare(`DELETE FROM ${x}`)))
  await t.db.prepare(`UPDATE settings SET setting_value = 'Y' WHERE setting_key = 'BANK_PUSH_HOLD_CANCEL'`).run()
  await mode('LIVE')
  phone = await addPhone()
  await beat()
})

const mode = (v: string) => t.db.prepare(`UPDATE settings SET setting_value = ? WHERE setting_key = 'BANK_PUSH_MODE'`).bind(v).run()
const addPhone = async (name = '공기계1') => (await t.call(admin, 'POST', '/api/admin/bank-devices', { name })).body.token as string
/** 공기계 앱처럼 호출 (x-client 헤더 없음) */
async function dpush(path: string, body: unknown, token: string | null = phone, id = 'phone-0001', raw?: string) {
  const res = await app.request(`http://x/dpush/${path}`, {
    method: 'POST', body: raw ?? JSON.stringify(body), headers: { 'content-type': 'application/json', ...(id ? { 'x-device-id': id } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
  }, t.env)
  return { status: res.status, body: (await res.json()) as any }
}
const nowStr = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 19).replace('T', ' ')
const noti = (raw: string, o = {}) => ({ dedup_key: `key-000${++seq}`, package_name: 'test.bank', raw_text: raw, posted_at: nowStr(), ...o })
const pay = (raw: string, o = {}) => dpush('ingest', noti(raw, o))
const beat = (o = {}, token = phone) => dpush('heartbeat', { battery: 80, charging: true, listener: true, queue_cnt: 0, app_ver: '1.0', ...o }, token)
const cron = async () => { await worker.scheduled({} as ScheduledController, t.env, { waitUntil() {} } as unknown as ExecutionContext) }
const book = async (tk: string, o = {}) => (await t.call(tk, 'POST', '/api/my/bookings', { space_id: 1, date: '2027-01-07', start_hour: 10, hours: 2, price_type: 'HOUR', depositor_name: '홍길동', ...o })).body.order_id as number
const order = (id: number) => t.db.prepare('SELECT o.*, b.status AS b_status FROM orders o JOIN bookings b ON b.order_id = o.order_id WHERE o.order_id = ?').bind(id).first<any>()
const deps = async () => (await t.db.prepare('SELECT * FROM bank_deposits ORDER BY deposit_id').all<any>()).results
const last = async () => (await deps()).at(-1)
const count = (type: string) => t.val(`SELECT count(*) FROM notifications WHERE noti_type = '${type}'`)
/** 환불 처리 화면처럼 계좌를 본 뒤 완료 처리 */
const refundDone = async (id: unknown, o = {}) => t.call(staff, 'POST', `/api/admin/refunds/${id}/done`, { account_version: (await t.call(staff, 'GET', `/api/admin/refunds/${id}/account`)).body.version, ...o })
const link = (id: number, body: object, tk = staff) => t.call(tk, 'POST', `/api/admin/bank-deposits/${id}/link`, body)

describe('공기계 인증', () => {
  test('토큰 없음·틀림·폐기는 401, DB에는 해시만', async () => {
    expect((await dpush('heartbeat', {}, null)).status).toBe(401)
    expect((await dpush('heartbeat', {}, 'nope')).status).toBe(401)
    const d = await t.db.prepare('SELECT * FROM bank_devices').first<any>()
    expect(JSON.stringify(d)).not.toContain(phone)
    expect(d.token_tail).toBe(phone.slice(-4))
    expect((await t.call(admin, 'POST', `/api/admin/bank-devices/${d.device_id}/revoke`)).status).toBe(200)
    expect((await beat()).status).toBe(401)
    expect((await pay('입금 6,000원 홍길동')).status).toBe(401)
    expect(await deps()).toHaveLength(0)
  })
  test('처음 연결한 폰이 아니면 401, 고유값이 없으면 400', async () => {
    expect((await dpush('heartbeat', {}, phone, 'phone-9999')).status).toBe(401)
    expect((await dpush('ingest', noti('입금 6,000원 홍길동'), phone, 'phone-9999')).status).toBe(401)
    expect((await dpush('heartbeat', {}, phone, '')).status).toBe(400)
    expect((await beat()).status).toBe(200)
  })
  test('크기·형식·횟수 제한', async () => {
    expect((await dpush('ingest', null, phone, 'phone-0001', JSON.stringify(noti('가'.repeat(20_000))))).status).toBe(413)
    expect((await dpush('ingest', null, phone, 'phone-0001', '[]')).status).toBe(400)
    for (const o of [{ raw_text: '' }, { raw_text: '가'.repeat(2001) }, { posted_at: '2027-01-05T09:00:00Z' }, { dedup_key: 'x' }, { package_name: 'a b' }]) expect((await pay('입금 6,000원 홍길동', o)).status).toBe(400)
    expect((await beat({ battery: 101 })).status).toBe(400)
    t.env.BANK_LIMITER = { limit: async ({ key }) => ({ success: !key.startsWith('device:') }) }
    expect((await beat()).status).toBe(429)
    delete t.env.BANK_LIMITER
    expect(await deps()).toHaveLength(0)
  })
  test('공기계 관리는 최종관리자만, 입금내역은 직원도', async () => {
    expect((await t.call(staff, 'GET', '/api/admin/bank-devices')).status).toBe(403)
    expect((await t.call(staff, 'POST', '/api/admin/bank-devices', { name: 'x' })).status).toBe(403)
    expect((await t.call(staff, 'POST', '/api/admin/bank-devices/1/revoke')).status).toBe(403)
    expect((await t.call(staff, 'GET', '/api/admin/bank-deposits')).status).toBe(200)
    expect((await t.call(a, 'GET', '/api/admin/bank-deposits')).status).toBe(403)
    const r = await t.call(admin, 'GET', '/api/admin/bank-devices')
    expect(r.body.list[0]).toMatchObject({ name: '공기계1', battery: 80, lost: 0, pinned: 1 })
    expect(Object.keys(r.body.list[0])).not.toEqual(expect.arrayContaining(['token_hash']))
  })
})

describe('자동 확정', () => {
  test('금액과 이름이 같은 신청이 1건이면 확정하고 고객에게 알림', async () => {
    const id = await book(a)
    expect((await pay('입금 6,000원 홍 길-동 잔액 1')).body).toEqual({ ok: true, saved: true, duplicate: false })
    expect(await order(id)).toMatchObject({ status: 'PAID', confirm_method: 'AUTO', confirmed_by: null, confirmed_at: START, b_status: 'CONFIRMED' })
    expect(await last()).toMatchObject({ match_status: 'AUTO', order_id: id, handled_by: null })
    expect(await count('CONFIRMED')).toBe(1)
    expect(await count('DEPOSIT_CHECK')).toBe(0)
    expect(await t.val(`SELECT count(*) FROM audit_logs WHERE action = '자동입금확인' AND user_id IS NULL`)).toBe(1)
  })
  test('"입금했어요" 상태도 확정. 월 이용권은 이용 중으로', async () => {
    const id = (await t.call(a, 'POST', '/api/my/passes', { space_id: 3, product_id: 1, start_date: '2027-01-10', depositor_name: '홍길동' })).body.order_id
    await t.call(a, 'POST', `/api/my/orders/${id}/claim`)
    await pay('입금 600,000원 홍길동')
    expect(await t.val('SELECT status FROM passes')).toBe('ACTIVE')
  })
  test('같은 알림을 여러 번 보내도 한 번만 저장', async () => {
    const id = await book(a), id2 = await book(a, { start_hour: 14 })
    await t.call(a, 'POST', `/api/my/orders/${id2}/cancel`, { expect_refund: false })
    const n = noti('입금 6,000원 홍길동')
    const r = await Promise.all([dpush('ingest', n), dpush('ingest', n), dpush('ingest', n)])
    expect(r.map((x) => x.body.duplicate).sort()).toEqual([false, true, true])
    expect(await deps()).toHaveLength(1)
    expect((await order(id)).status).toBe('PAID')
    expect(await count('CONFIRMED')).toBe(1)
    expect((await last()).dedup_key).not.toContain('key-')
  })
  test('동명·동액 2건이면 확정하지 않고 직원에게', async () => {
    const x = await book(a), y = await book(b, { start_hour: 14 })
    await pay('입금 6,000원 홍길동')
    expect([(await order(x)).status, (await order(y)).status]).toEqual(['PENDING', 'PENDING'])
    expect(await last()).toMatchObject({ match_status: 'UNMATCHED', order_id: null })
    expect(await count('DEPOSIT_CHECK')).toBe(2) // 직원, 최종관리자
  })
  test('서로 다른 입금 2건이 동시에 와도 주문 하나에 하나만', async () => {
    const id = await book(a)
    await Promise.all([pay('입금 6,000원 홍길동 잔액 1'), pay('입금 6,000원 홍길동 잔액 2')])
    expect((await deps()).map((d) => d.match_status).sort()).toEqual(['AUTO', 'UNMATCHED'])
    expect((await order(id)).status).toBe('PAID')
    expect(await count('CONFIRMED')).toBe(1)
  })
  test('이름 앞부분만 같거나 금액만 같으면 추천', async () => {
    const id = await book(a, { depositor_name: '주식회사공유오피스' })
    await pay('입금 6,000원 주식회사공유')
    expect(await last()).toMatchObject({ match_status: 'SUGGEST', suggest_order_id: id, note: '이름의 앞부분만 같음' })
    await pay('입금 6,000원 김철수')
    expect(await last()).toMatchObject({ match_status: 'SUGGEST', suggest_order_id: id, note: '금액만 같고 이름이 다름' })
    await pay('입금 7,000원 주식회사공유오피스')
    expect((await last()).match_status).toBe('UNMATCHED')
    expect((await order(id)).status).toBe('PENDING')
  })
  test('취소된 뒤 들어온 입금은 되살리지 않고 환불 등록으로 연결', async () => {
    const id = await book(a)
    for (const m of ['08:55', '09:20', '09:35']) { setNow(`2027-01-05 ${m}:00`); await beat() }
    await cron()
    expect((await order(id)).status).toBe('EXPIRED')
    await pay('입금 6,000원 홍길동')
    const d = await last()
    expect(d).toMatchObject({ match_status: 'SUGGEST', suggest_order_id: id })
    expect(await order(id)).toMatchObject({ status: 'EXPIRED', b_status: 'CANCELLED' })
    expect((await link(d.deposit_id, { order_id: id })).status).toBe(409)
    expect((await link(d.deposit_id, { order_id: id, refund_amount: 6001 })).status).toBe(400)
    expect((await link(d.deposit_id, { order_id: id, refund_amount: 6000 })).status).toBe(200)
    expect(await order(id)).toMatchObject({ status: 'REFUND_WAIT', b_status: 'CANCELLED', confirmed_by: 2 })
    expect(await t.val('SELECT amount FROM refunds')).toBe(6000)
    expect((await link(d.deposit_id, { order_id: id, refund_amount: 6000 })).status).toBe(409)
  })
  test('직원이 먼저 확인한 신청에는 연결만. 같은 사람의 다른 신청은 확정하지 않음', async () => {
    const id = await book(a), posted_at = nowStr()
    setNow('2027-01-05 08:40:00')
    await t.call(staff, 'POST', `/api/admin/orders/${id}/confirm`)
    const second = await book(a, { start_hour: 14 })
    await pay('입금 6,000원 홍길동', { posted_at }) // 늦게 도착한 첫 입금
    expect((await order(second)).status).toBe('PENDING')
    expect((await last()).match_status).toBe('UNMATCHED')
    await t.call(a, 'POST', `/api/my/orders/${second}/cancel`, { expect_refund: false })
    await pay('입금 6,000원 홍길동 잔액 9', { posted_at })
    expect(await last()).toMatchObject({ match_status: 'AUTO', order_id: id })
    expect(await order(id)).toMatchObject({ confirm_method: 'STAFF', confirmed_by: 2 })
    expect(await count('CONFIRMED')).toBe(1)
  })
  test('같은 내용이 다른 키로 다시 와도 새 신청을 확정하지 않음', async () => {
    await book(a)
    await pay('입금 6,000원 홍길동 잔액 1')
    const id = await book(a, { start_hour: 14 })
    await pay('입금 6,000원 홍길동 잔액 1')
    expect((await order(id)).status).toBe('PENDING')
    expect((await last()).match_status).toBe('UNMATCHED')
  })
  test('B1 다른 기기나 재발급한 토큰으로 같은 알림이 와도 한 번만', async () => {
    const x = await book(a)
    await pay('입금 6,000원 홍길동 잔액 1')
    const p2 = await addPhone('공기계2'), y = await book(a, { start_hour: 14 })
    expect((await dpush('ingest', noti('입금 6,000원 홍길동 잔액 1'), p2, 'phone-0002')).status).toBe(200)
    expect([(await order(x)).status, (await order(y)).status]).toEqual(['PAID', 'PENDING'])
    expect((await last()).match_status).toBe('UNMATCHED')
  })
  test('B2 다른 고객의 취소된 신청과 이름·금액이 같으면 추천, 같은 고객의 재신청은 확정', async () => {
    const old = await book(a)
    await t.call(a, 'POST', `/api/my/orders/${old}/cancel`, { expect_refund: false })
    const other = await book(b)
    await pay('입금 6,000원 홍길동')
    expect((await order(other)).status).toBe('PENDING')
    expect(await last()).toMatchObject({ match_status: 'SUGGEST', suggest_order_id: other })
    await t.call(b, 'POST', `/api/my/orders/${other}/cancel`, { expect_refund: false })
    await t.db.prepare('DELETE FROM bank_deposits').run()
    await t.db.prepare('UPDATE orders SET depositor_name = ? WHERE order_id = ?').bind('다른이름', other).run()
    const again = await book(a)
    await pay('입금 6,000원 홍길동 잔액 1')
    expect((await order(again)).status).toBe('PAID')
  })
  test('B3 등록하지 않은 앱의 알림은 저장하지 않음', async () => {
    for (const package_name of ['com.example.talk', 'constructor', '__proto__']) expect(await pay('엄마: 내일 만나', { package_name })).toEqual({ status: 200, body: { ok: true, saved: false, duplicate: false } })
    expect(await deps()).toHaveLength(0)
  })
  test('B4 입금자명에 금액 문구를 넣어도 확정하지 않음', async () => {
    const id = await book(a, { hours: 1 }), big = await book(b, { start_hour: 14, depositor_name: '홍길동' })
    for (const n of ['입금 6,000원 홍길동', '홍길동 6,000원', '홍길동\n입금 6,000원 홍길동']) await pay(`입금 1원 ${n}`)
    for (const d of await deps()) expect(d).toMatchObject({ direction: 'UNKNOWN', match_status: 'UNMATCHED', amount: null })
    expect([(await order(id)).status, (await order(big)).status]).toEqual(['PENDING', 'PENDING'])
    // 누구나 문구를 보낼 수 있는 문자·메신저 앱은 등록 금지
    expect(Object.keys(BANK_PARSERS).filter((k) => /messag|mms|sms|talk|telegram|whatsapp|line\.android/i.test(k))).toEqual([])
  })
  test('신청보다 1시간 넘게 앞선 입금은 쓰지 않음', async () => {
    const id = await book(a, { depositor_name: '고객A' }) // 입금이 신청보다 앞서면 회원 이름까지 같아야 확정
    await pay('입금 6,000원 고객A', { posted_at: '2027-01-05 07:29:00' })
    expect((await order(id)).status).toBe('PENDING')
    await pay('입금 6,000원 고객A 잔액 1', { posted_at: '2027-01-05 07:31:00' })
    expect((await order(id)).status).toBe('PAID')
  })
  test('출금은 무시, 모르는 문구와 규칙이 없는 은행은 저장만', async () => {
    const id = await book(a)
    await pay('출금 6,000원 홍길동')
    expect(await last()).toMatchObject({ direction: 'OUT', match_status: 'IGNORED' })
    expect((await link((await last()).deposit_id, { order_id: id })).status).toBe(409)
    await pay('[광고] 6,000원 홍길동')
    await pay('입금 6,000원 홍길동', { package_name: 'new.bank' })
    for (const d of (await deps()).slice(1)) expect(d).toMatchObject({ direction: 'UNKNOWN', match_status: 'UNMATCHED', amount: null })
    await cron()
    expect((await order(id)).status).toBe('PENDING')
    expect(await count('DEPOSIT_CHECK')).toBe(0)
  })
  test('모드: 끔은 저장 안 함, 수집만은 저장만, 맞추기만은 추천까지', async () => {
    const id = await book(a)
    await mode('OFF')
    expect((await pay('입금 6,000원 홍길동')).body.saved).toBe(false)
    await mode('CAPTURE')
    await pay('입금 6,000원 홍길동 잔액 1')
    await mode('LIVE'); await cron() // 수집만 한 지난 입금으로 확정하면 안 됨
    expect(await deps()).toHaveLength(1)
    expect((await last()).match_status).toBe('NEW')
    await mode('SHADOW')
    await pay('입금 6,000원 홍길동 잔액 2')
    expect(await last()).toMatchObject({ match_status: 'SUGGEST', suggest_order_id: id })
    expect((await order(id)).status).toBe('PENDING')
    // 기존 입금 확인 화면에서 확정하면 추천 입금도 연결
    expect((await t.call(staff, 'POST', `/api/admin/orders/${id}/confirm`)).status).toBe(200)
    expect(await last()).toMatchObject({ match_status: 'MANUAL', order_id: id, handled_by: 2 })
  })
  test('저장 뒤 맞추기가 중단된 입금은 5분 작업이 처리', async () => {
    const id = await book(a)
    await t.db.prepare(`INSERT INTO bank_deposits (device_id, dedup_key, package_name, raw_text, posted_at, direction, amount, depositor_name, created_at)
      SELECT device_id, 'k', 'test.bank', 'x', ?1, 'IN', 6000, '홍길동', ?1 FROM bank_devices`).bind(START).run()
    setNow('2027-01-05 09:40:00') // 입금기한은 지났지만 입금을 먼저 맞춘다
    await cron()
    expect((await order(id)).status).toBe('PAID')
  })
  test('자동 확정한 주문은 환불을 마쳐도 확인자가 비어 있음', async () => {
    const id = await book(a)
    await pay('입금 6,000원 홍길동')
    await t.call(a, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: true, bank_name: '국민', account_no: '123-456-789', holder_name: '홍길동' })
    expect((await refundDone(await t.val('SELECT refund_id FROM refunds'))).status).toBe(200)
    expect(await order(id)).toMatchObject({ status: 'REFUNDED', confirm_method: 'AUTO', confirmed_by: null, confirmed_at: START })
  })
  test('R2 입금한 뒤에 신청하면 5분 작업이 확정. 직원 알림은 한 번만', async () => {
    await pay('입금 6,000원 고객A')
    expect((await last()).match_status).toBe('UNMATCHED')
    setNow('2027-01-05 08:50:00'); await cron()
    const id = await book(a, { depositor_name: '고객 A' })
    await cron()
    expect((await order(id)).status).toBe('PAID')
    expect(await last()).toMatchObject({ match_status: 'AUTO', order_id: id })
    expect(await count('DEPOSIT_CHECK')).toBe(2)
    await pay('입금 9,000원 고객B')
    const late = async () => { setNow('2027-01-05 09:55:00'); return book(b, { start_hour: 14, hours: 3, depositor_name: '고객B' }) }
    const id2 = await late(); await cron(); await cron() // 1시간을 넘긴 신청
    expect((await order(id2)).status).toBe('PENDING')
    expect(await count('DEPOSIT_CHECK')).toBe(4)
  })
  test('B7 직원이 입금 연결 없이 확정한 같은 금액 신청이 있으면 추천만', async () => {
    const x = await book(a), y = await book(b, { start_hour: 14, depositor_name: '이영희' })
    await pay('입금 6,000원 고객A') // 같은 금액 신청이 2건이라 미매칭
    expect((await last()).match_status).toBe('UNMATCHED')
    await t.call(staff, 'POST', `/api/admin/orders/${x}/confirm`)
    const next = await book(a, { start_hour: 17, depositor_name: '고객A' }); await cron()
    expect([(await order(next)).status, (await order(y)).status]).toEqual(['PENDING', 'PENDING'])
    expect(await last()).toMatchObject({ match_status: 'SUGGEST', suggest_order_id: next })
    // 폰이 끊겨 알림이 늦게 온 경우도 같다
    await t.db.prepare('DELETE FROM bank_deposits').run()
    await pay('입금 6,000원 고객A 잔액 1', { posted_at: START })
    expect((await order(next)).status).toBe('PENDING')
  })
  test('B8 먼저 온 입금에 맞춰 다른 고객이 신청하면 추천만', async () => {
    await pay('입금 6,000원 고객A')
    const id = await book(b, { depositor_name: '고객A' }); await cron()
    expect((await order(id)).status).toBe('PENDING')
    expect(await last()).toMatchObject({ match_status: 'SUGGEST', suggest_order_id: id })
  })
  test('B8 입금 뒤에 이름을 입금자명으로 바꾸거나 늦게 온 첫 알림이어도 추천만', async () => {
    const rename = (name: string) => t.call(b, 'PUT', '/api/me', { name, phone: '010-0000-0000' })
    await pay('입금 6,000원 고객A')
    setNow('2027-01-05 08:33:00')
    expect((await rename('고객A')).status).toBe(200)
    const id = await book(b, { depositor_name: '고객A' }); await cron()
    expect((await order(id)).status).toBe('PENDING')
    // 폰이 끊겨 입금 알림이 신청보다 늦게 들어온 경우
    await t.db.prepare('DELETE FROM bank_deposits').run()
    await pay('입금 6,000원 고객A 잔액 1', { posted_at: START })
    expect((await order(id)).status).toBe('PENDING')
    expect(await last()).toMatchObject({ match_status: 'SUGGEST', suggest_order_id: id })
    await t.db.prepare(`UPDATE users SET name = '고객B', updated_at = NULL WHERE user_id = 4`).run()
  })
  test('R2 이미 환불·확정에 쓴 주문을 추천한 입금은 다시 맞추지 않음', async () => {
    const id = await book(a, { depositor_name: '홍길동이' })
    await pay('입금 6,000원 홍길동') // 앞부분만 같은 추천
    await t.call(staff, 'POST', `/api/admin/orders/${id}/confirm`)
    setNow('2027-01-05 08:35:00')
    const next = await book(a, { start_hour: 14 }); await cron()
    expect((await order(next)).status).toBe('PENDING')
  })
  test('입금했다고 알린 취소 건이 있으면 같은 고객의 새 신청도 확정하지 않음', async () => {
    const id = await book(a)
    await t.call(a, 'POST', `/api/my/orders/${id}/claim`)
    await t.call(a, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: true, bank_name: '국민', account_no: '123-456-789', holder_name: '홍길동' })
    const next = await book(a)
    await pay('입금 6,000원 홍길동')
    expect((await order(next)).status).toBe('PENDING')
    expect(await last()).toMatchObject({ match_status: 'SUGGEST', suggest_order_id: next })
  })
  test('R5 등록된 은행의 읽지 못한 문구는 확인 필요로 두고 한 시간에 한 번 알림', async () => {
    for (let i = 0; i < 3; i++) await pay(`새 형식 문구 ${i}`)
    expect(await count('DEPOSIT_UNREAD')).toBe(2)
    expect((await t.call(staff, 'GET', '/api/admin/dashboard')).body.summary.deposit_open).toBe(3)
    expect((await t.call(staff, 'GET', '/api/admin/bank-deposits?state=OPEN')).body.total).toBe(3)
    setNow('2027-01-05 09:31:00'); await pay('새 형식 문구 4')
    expect(await count('DEPOSIT_UNREAD')).toBe(4)
    await mode('CAPTURE'); setNow('2027-01-05 11:00:00'); await pay('새 형식 문구 5')
    expect((await last()).match_status).toBe('NEW')
    expect(await count('DEPOSIT_UNREAD')).toBe(4)
  })
  test('이름 비교 규칙', () => {
    const o = (name: string, x = {}) => ({ order_id: 1, depositor_name: name, status: 'PENDING', res_status: 'HOLD', confirmed_at: null, ...x }) as OrderRow
    expect(normName('(주) 홍-길 동')).toBe('주홍길동')
    expect(decide('홍길동', [o('홍길동'), o('홍길동이')]).kind).toBe('CONFIRM')
    expect(decide('홍길', [o('홍길동')]).kind).toBe('SUGGEST')
    expect(decide('홍길', [o('홍길동'), o('홍길순')]).kind).toBe('UNMATCHED')
    expect(decide(null, [o('홍길동')]).kind).toBe('SUGGEST')
    expect(decide('--', [o('--')]).kind).toBe('SUGGEST')
    expect(decide('홍길동', []).kind).toBe('UNMATCHED')
  })
})

describe('직원 처리', () => {
  test('B5 원문은 최종관리자만', async () => {
    await pay('입금 7,000원 김철수 잔액 123,456')
    const s = (await t.call(staff, 'GET', '/api/admin/bank-deposits')).body, m = (await t.call(admin, 'GET', '/api/admin/bank-deposits')).body
    expect(JSON.stringify(s)).not.toContain('123,456')
    expect(s.list[0]).toMatchObject({ raw_text: null, has_raw: 1, amount: 7000 })
    expect([m.list[0].raw_text, m.total]).toEqual(['입금 7,000원 김철수 잔액 123,456', 1])
  })
  test('연결하면 확정, 이미 쓴 입금과 연결된 주문은 거부', async () => {
    const x = await book(a), y = await book(b, { start_hour: 14 })
    await pay('입금 6,000원 홍길동'); await pay('입금 6,000원 홍길동 잔액 1')
    const [d1, d2] = await deps()
    const c = await t.call(staff, 'GET', `/api/admin/bank-deposits/${d1.deposit_id}/candidates`)
    expect(c.body.list.map((o: any) => o.order_id).sort()).toEqual([x, y].sort())
    const found = async (q: string) => (await t.call(staff, 'GET', `/api/admin/bank-deposits/${d1.deposit_id}/candidates?q=${encodeURIComponent(q)}`)).body.list.length
    expect([await found('010-0000-0000'), await found('01000000000'), await found('010-9999-0000')]).toEqual([2, 2, 0]) // 붙임표를 넣어도 찾는다
    const r = await Promise.all([link(d1.deposit_id, { order_id: x }), link(d1.deposit_id, { order_id: y }), link(d2.deposit_id, { order_id: x })])
    expect(r.filter((z) => z.status === 200).length).toBeGreaterThanOrEqual(1)
    expect(r.filter((z) => z.status === 409).length).toBeGreaterThanOrEqual(1)
    // 주문 상태와 입금 연결이 항상 짝이 맞아야 한다
    expect(await t.val(`SELECT count(*) FROM orders o WHERE (o.status = 'PAID') <> EXISTS (SELECT 1 FROM bank_deposits d WHERE d.order_id = o.order_id)`)).toBe(0)
    expect(await t.val(`SELECT count(*) FROM audit_logs WHERE action = '입금연결'`)).toBe(r.filter((z) => z.status === 200).length)
  })
  test('금액이 다르면 확인값이 필요하고, 나머지 입금은 메모와 함께 무시', async () => {
    const id = await book(a)
    await pay('입금 2,000원 홍길동'); await pay('입금 4,000원 홍길동')
    const [d1, d2] = await deps()
    expect((await link(d1.deposit_id, { order_id: id })).status).toBe(409)
    expect((await link(d1.deposit_id, { order_id: id, amount_ok: true, note: '2건으로 나눠 냄' })).status).toBe(200)
    expect(await order(id)).toMatchObject({ status: 'PAID', confirm_method: 'STAFF', confirmed_by: 2, b_status: 'CONFIRMED' })
    expect((await link(d2.deposit_id, { order_id: id, amount_ok: true })).status).toBe(409)
    expect((await t.call(staff, 'POST', `/api/admin/bank-deposits/${d2.deposit_id}/ignore`, { note: `주문 ${id} 나머지` })).status).toBe(200)
    expect(await last()).toMatchObject({ match_status: 'IGNORED', note: `주문 ${id} 나머지`, order_id: null, handled_by: 2 })
    expect((await t.call(staff, 'POST', `/api/admin/bank-deposits/${d1.deposit_id}/ignore`, {})).status).toBe(409)
  })
  test('입금 여부를 몰랐던 환불 대기 건에 연결하면 입금 확인으로 기록', async () => {
    const id = await book(a)
    await t.call(a, 'POST', `/api/my/orders/${id}/claim`)
    await t.call(a, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: true, bank_name: '국민', account_no: '123-456-789', holder_name: '홍길동' })
    await pay('입금 6,000원 홍길동')
    expect(await last()).toMatchObject({ match_status: 'SUGGEST', suggest_order_id: id })
    expect((await link((await last()).deposit_id, { order_id: id })).status).toBe(200)
    expect(await order(id)).toMatchObject({ status: 'REFUND_WAIT', confirmed_by: 2 })
    expect(await t.val('SELECT count(*) FROM refunds')).toBe(1)
  })
})

describe('매출과 환불', () => {
  const expire = async (id: number) => { await mode('SHADOW'); setNow('2027-01-05 09:35:00'); await cron(); expect((await order(id)).status).toBe('EXPIRED'); await mode('LIVE') }
  const summary = async () => { const s = (await t.call(staff, 'GET', '/api/admin/dashboard')).body.summary; return [s.sales, s.refunds] }
  const rid = () => t.val('SELECT max(refund_id) FROM refunds')
  test('R6 금액이 다른 입금을 취소된 신청에 연결하면 실제 입금액이 매출. 나눠 낸 확정 예약은 신청 금액', async () => {
    const id = await book(a)
    await expire(id)
    await pay('입금 2,000원 홍길동')
    expect((await link((await last()).deposit_id, { order_id: id, amount_ok: true, refund_amount: 2000 })).status).toBe(200)
    const n = await rid()
    await t.call(staff, 'PUT', `/api/admin/refunds/${n}/account`, { bank_name: '국민', account_no: '123456789', holder_name: '홍길동' })
    expect((await refundDone(n)).status).toBe(200)
    expect(await summary()).toEqual([2000, 2000])
    const split = await book(b)
    await pay('입금 1,000원 나눔')
    await link((await last()).deposit_id, { order_id: split, amount_ok: true })
    expect(await summary()).toEqual([8000, 2000])
  })
  test('R7 다른 직원이 입금을 연결한 환불은 "입금 없음"으로 지우지 못함', async () => {
    const id = await book(a)
    await t.call(a, 'POST', `/api/my/orders/${id}/claim`)
    await t.call(a, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: true, bank_name: '국민', account_no: '123-456-789', holder_name: '홍길동' })
    await pay('입금 6,000원 홍길동')
    const d = (await last()).deposit_id, n = await rid()
    const [v, l] = await Promise.all([t.call(staff, 'POST', `/api/admin/refunds/${n}/void`), link(d, { order_id: id })])
    expect([v.status, l.status].sort()).toEqual([200, 409])
    // 조회와 삭제 사이에 연결된 경우를 재현: 삭제 문장 직전에 입금 확인을 기록
    const id2 = await book(a, { start_hour: 14 })
    await t.call(a, 'POST', `/api/my/orders/${id2}/claim`)
    await t.call(a, 'POST', `/api/my/orders/${id2}/cancel`, { expect_refund: true, bank_name: '국민', account_no: '123-456-789', holder_name: '홍길동' })
    const n2 = await rid(), db = t.env.DB
    t.env.DB = new Proxy(db, { get(o, k) {
      if (k === 'batch') return async (x: D1PreparedStatement[]) => { await db.prepare('UPDATE orders SET confirmed_by = 2, confirmed_at = ? WHERE order_id = ?').bind(START, id2).run(); return db.batch(x) }
      const f = Reflect.get(o, k); return typeof f === 'function' ? f.bind(o) : f
    } })
    const r = await t.call(staff, 'POST', `/api/admin/refunds/${n2}/void`)
    t.env.DB = db
    expect(r.status).toBe(409)
    expect((await order(id2)).status).toBe('REFUND_WAIT')
    expect(await rid()).toBe(n2)
  })
  test('R8 환불 등록·완료 화면에서 처리해도 추천 입금을 연결해 다른 예약에 쓰이지 않음', async () => {
    const id = await book(a)
    await expire(id)
    await pay('입금 6,000원 홍길동')
    expect((await t.call(staff, 'POST', `/api/admin/orders/${id}/refund`, { refund_amount: 6000 })).status).toBe(200)
    expect(await last()).toMatchObject({ match_status: 'MANUAL', order_id: id, handled_by: 2 })
    expect(await order(id)).toMatchObject({ status: 'REFUND_WAIT', confirmed_by: 2 })
    // 고객이 입금했다고 알리고 취소한 건을 환불 완료 화면에서 바로 처리
    const id2 = await book(a, { start_hour: 14, hours: 1 })
    await t.call(a, 'POST', `/api/my/orders/${id2}/claim`)
    await t.call(a, 'POST', `/api/my/orders/${id2}/cancel`, { expect_refund: true, bank_name: '국민', account_no: '123-456-789', holder_name: '홍길동' })
    await pay('입금 3,000원 홍길동')
    expect((await refundDone(await rid(), { deposit_checked: true })).status).toBe(200)
    expect(await last()).toMatchObject({ match_status: 'MANUAL', order_id: id2 })
    const next = await book(a, { start_hour: 14, hours: 1 }); await cron()
    expect((await order(next)).status).toBe('PENDING')
  })
})

describe('감시와 정리', () => {
  test('끊김은 한 번만 알리고 다시 연결되면 초기화', async () => {
    setNow('2027-01-05 08:59:00'); await cron()
    expect(await count('DEVICE_LOST')).toBe(0)
    setNow('2027-01-05 09:01:00'); await cron(); await cron()
    expect(await count('DEVICE_LOST')).toBe(2)
    await beat()
    setNow('2027-01-05 09:40:00'); await cron()
    expect(await count('DEVICE_LOST')).toBe(4)
  })
  test('배터리 알림 직후 꺼져도 끊김 알림이 나가고, 알림 받기가 꺼져도 알림', async () => {
    await beat({ battery: 15, charging: false }); await cron(); await beat({ battery: 14, charging: false }); await cron()
    expect(await count('DEVICE_BATTERY')).toBe(2)
    setNow('2027-01-05 09:10:00'); await cron()
    expect(await count('DEVICE_LOST')).toBe(2)
    await beat(); await cron()
    await beat({ listener: false }); await cron(); await beat({ listener: false }); await cron()
    expect(await count('DEVICE_LOST')).toBe(4)
  })
  test('90일 지난 알림은 원문만 삭제', async () => {
    await pay('입금 7,000원 김철수')
    setNow('2027-04-05 08:29:59'); await cron()
    expect((await last()).raw_text).not.toBeNull()
    setNow('2027-04-05 08:30:00'); await cron()
    expect(await last()).toMatchObject({ raw_text: null, amount: 7000, depositor_name: '김철수' })
  })
})

describe('끊긴 동안 자동취소 멈춤', () => {
  const st = async (id: number) => (await order(id)).status
  test('모두 끊기면 멈추고, 다시 연결된 뒤 10분까지 미룸', async () => {
    const id = await book(a)
    setNow('2027-01-05 09:40:00'); await cron()
    expect(await st(id)).toBe('PENDING')
    expect((await t.call(a, 'GET', `/api/my/orders/${id}`)).body.order.status).toBe('PENDING')
    await book(b, { start_hour: 14 }) // 신청할 때의 자동취소도 멈춤
    expect(await st(id)).toBe('PENDING')
    await beat(); setNow('2027-01-05 09:49:00'); await beat(); await cron()
    expect(await st(id)).toBe('PENDING')
    setNow('2027-01-05 09:50:00'); await cron()
    expect(await st(id)).toBe('EXPIRED')
  })
  test('B6 신호는 오는데 알림 받기가 꺼져 있어도 멈추고, 켜지면 10분 뒤 취소', async () => {
    const id = await book(a)
    for (const m of ['08:55', '09:20', '09:31']) { setNow(`2027-01-05 ${m}:00`); await beat({ listener: false }) }
    await cron()
    expect(await st(id)).toBe('PENDING')
    setNow('2027-01-05 09:35:00'); await beat()
    setNow('2027-01-05 09:44:00'); await beat(); await cron()
    expect(await st(id)).toBe('PENDING')
    setNow('2027-01-05 09:45:00'); await cron()
    expect(await st(id)).toBe('EXPIRED')
  })
  test('다시 연결되어 밀린 알림이 오면 확정', async () => {
    const id = await book(a)
    setNow('2027-01-05 09:40:00'); await cron(); await beat()
    await pay('입금 6,000원 홍길동', { posted_at: '2027-01-05 08:50:00' }); await cron()
    expect(await st(id)).toBe('PAID')
  })
  test('멈춘 동안은 기한이 지나도 "입금했어요"를 받음', async () => {
    const id = await book(a)
    setNow('2027-01-05 09:40:00')
    expect((await t.call(a, 'POST', `/api/my/orders/${id}/claim`)).status).toBe(200)
  })
  test('이용 시작 시각이 지난 예약은 취소', async () => {
    const id = await book(a, { date: '2027-01-05', start_hour: 10 }), later = await book(b, { date: '2027-01-05', start_hour: 14 })
    setNow('2027-01-05 10:00:00'); await cron()
    expect([await st(id), await st(later)]).toEqual(['EXPIRED', 'PENDING'])
  })
  test('LIVE가 아니거나, 기기가 없거나, 하나라도 정상이거나, 설정이 N이면 그대로 취소', async () => {
    const cases: (() => Promise<unknown>)[] = [
      () => mode('SHADOW'),
      () => t.db.prepare(`UPDATE bank_devices SET status = 'REVOKED', revoked_at = created_at`).run(),
      async () => { const p2 = await addPhone('공기계2'); setNow('2027-01-05 09:20:00'); await dpush('heartbeat', {}, p2, 'phone-0002'); setNow('2027-01-05 09:35:00'); await dpush('heartbeat', {}, p2, 'phone-0002'); await t.db.prepare(`UPDATE bank_devices SET resumed_at = NULL`).run() },
      () => t.call(admin, 'PUT', '/api/admin/settings', { BANK_PUSH_HOLD_CANCEL: 'N' }),
    ]
    for (const [i, prepare] of cases.entries()) {
      setNow(START); await mode('LIVE')
      await t.db.prepare(`UPDATE bank_devices SET status = 'ACTIVE', last_beat_at = ?`).bind(START).run()
      const id = await book(a, { start_hour: 8 + i })
      await prepare()
      setNow('2027-01-05 09:40:00'); await cron()
      expect([i, await st(id)]).toEqual([i, 'EXPIRED'])
      await t.db.prepare(`DELETE FROM bank_devices WHERE name = '공기계2'`).run()
    }
  })
  test('R1 폰 교체용 토큰을 발급하거나 처음 연결해도 멈춤이 바로 풀리지 않음', async () => {
    const id = await book(a)
    setNow('2027-01-05 09:40:00'); await cron()
    const p2 = await addPhone('새 폰'); await cron()
    expect(await st(id)).toBe('PENDING')
    await dpush('heartbeat', { listener: true }, p2, 'phone-0002'); await cron()
    expect(await st(id)).toBe('PENDING')
    setNow('2027-01-05 09:50:00'); await cron()
    expect(await st(id)).toBe('EXPIRED')
  })
  test('R3 직원 확인을 기다리는 입금이 있으면 이용 시작 전까지 취소하지 않음', async () => {
    const alive = async () => { for (const m of ['08:55', '09:20', '09:40']) { setNow(`2027-01-05 ${m}:00`); await beat() } }
    const x = await book(a, { date: '2027-01-05', start_hour: 13, depositor_name: '주식회사가나' }) // 이름 앞부분만 같은 추천
    const y = await book(a, { date: '2027-01-05', start_hour: 15, hours: 1 }), z = await book(b, { date: '2027-01-05', start_hour: 16, hours: 1 }) // 동명 2건
    const none = await book(b, { date: '2027-01-05', start_hour: 18, hours: 3 })
    await pay('입금 6,000원 주식회사'); await pay('입금 3,000원 홍길동')
    await alive(); await cron()
    expect([await st(x), await st(y), await st(z), await st(none)]).toEqual(['PENDING', 'PENDING', 'PENDING', 'EXPIRED'])
    expect((await t.call(a, 'POST', `/api/my/orders/${y}/claim`)).status).toBe(200)
    setNow('2027-01-05 13:00:00'); await cron()
    expect([await st(x), await st(z)]).toEqual(['EXPIRED', 'PENDING'])
  })
  test('R3 신청보다 훨씬 전에 온 입금은 취소를 막지 않음', async () => {
    await pay('입금 6,000원 홍길동')
    setNow('2027-01-05 10:00:00'); await beat()
    const id = await book(a)
    for (const m of ['10:25', '10:50', '11:01']) { setNow(`2027-01-05 ${m}:00`); await beat() }
    await cron()
    expect(await st(id)).toBe('EXPIRED')
  })
  test('R4 당일 시작 월 이용권은 멈춘 동안 그날은 취소하지 않고 다음 날 취소', async () => {
    const id = (await t.call(a, 'POST', '/api/my/passes', { space_id: 3, product_id: 1, start_date: '2027-01-05', depositor_name: '홍길동' })).body.order_id
    const ps = () => t.val(`SELECT status FROM orders WHERE order_id = ${id}`)
    setNow('2027-01-05 23:59:00'); await cron()
    expect(await ps()).toBe('PENDING')
    setNow('2027-01-06 00:00:00'); await cron()
    expect(await ps()).toBe('EXPIRED')
  })
  test('설정값 검사', async () => {
    for (const x of [{ BANK_PUSH_MODE: 'ON' }, { BANK_PUSH_ALERT_MIN: '5' }, { BANK_PUSH_HOLD_CANCEL: 'y' }]) expect((await t.call(admin, 'PUT', '/api/admin/settings', x)).status).toBe(400)
    expect((await t.call(staff, 'PUT', '/api/admin/settings', { BANK_PUSH_MODE: 'OFF' })).status).toBe(403)
  })
})
