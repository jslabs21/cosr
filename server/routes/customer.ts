import { Hono } from 'hono'
import { ApiError, type AppEnv, type Ctx } from '../env.ts'
import { limitTry, requireRole } from '../lib/auth.ts'
import { encryptAccount, maskAccount, maskSaved } from '../lib/crypto.ts'
import { all, audit, getSettings, notiStaff, notiUser, one, runChecked, waiter } from '../lib/db.ts'
import { holdCancel } from '../lib/bankdevice.ts'
import { waitingForStaff } from '../lib/depositwait.ts'
import { cancelOrder, createBooking, createPass, describe, expireOrders, findOrder, isShort, ORDER_SQL, refundable, useStart, type OrderRow } from '../lib/orders.ts'
import { now, today } from '../lib/time.ts'
import { date, idParam, int, readBody, text, type Body } from '../lib/validate.ts'

/** 로그인한 사용자(역할 공통)의 예약, 알림, 공지 */
export const customer = new Hono<AppEnv>()
customer.use('*', requireRole())

/** 고객은 본인 이름으로, 직원은 고객을 골라 대신 신청 */
async function orderFor(c: Ctx, b: Body): Promise<{ id: number; staff: boolean }> {
  const me = c.get('user')
  if (me.role === 'CUSTOMER') {
    await limitTry(c, `order:${me.user_id}`)
    return { id: me.user_id, staff: false }
  }
  const id = int(b, 'user_id', '고객', 1)
  if (!(await one(c.env.DB, `SELECT 1 FROM users WHERE user_id = ? AND role = 'CUSTOMER' AND status = 'ACTIVE'`, id))) throw new ApiError(404, '이용 중인 고객이 아닙니다.')
  return { id, staff: true }
}

customer.post('/bookings', async (c) => {
  const b = await readBody(c)
  const who = await orderFor(c, b)
  const day = b.price_type === 'DAY'
  const id = await createBooking(c, who.id, who.staff, {
    spaceId: int(b, 'space_id', '회의실', 1), date: date(b, 'date', '예약'), startHour: int(b, 'start_hour', '시작 시각', 0, 23),
    hours: day ? 0 : int(b, 'hours', '이용 시간', 1, 24), priceType: day ? 'DAY' : 'HOUR', depositor: text(b, 'depositor_name', '입금자명', 30),
  })
  return c.json({ order_id: id }, 201)
})

customer.post('/passes', async (c) => {
  const b = await readBody(c)
  const who = await orderFor(c, b)
  const id = await createPass(c, who.id, who.staff, {
    spaceId: int(b, 'space_id', '좌석', 1), productId: int(b, 'product_id', '이용권', 1),
    startDate: date(b, 'start_date', '시작'), startHour: b.start_hour === undefined ? undefined : int(b, 'start_hour', '시작 시각', 0, 23), depositor: text(b, 'depositor_name', '입금자명', 30),
  })
  return c.json({ order_id: id }, 201)
})

customer.get('/orders', async (c) => {
  await expireOrders(c.env, waiter(c))
  const type = c.req.query('type') === 'PASS' ? 'PASS' : 'BOOKING'
  return c.json({ today: today(), list: await all(c.env.DB, `${ORDER_SQL} WHERE o.user_id = ? AND o.order_type = ? ORDER BY o.order_id DESC LIMIT 200`, c.get('user').user_id, type) })
})

async function ownOrder(c: Ctx): Promise<OrderRow> {
  const o = await findOrder(c.env.DB, idParam(c))
  if (!o || o.user_id !== c.get('user').user_id) throw new ApiError(404, '신청 내역을 찾을 수 없습니다.')
  return o
}

/** 고객이 취소할 수 있는지와 환불 여부 */
function cancelRule(o: OrderRow, settings: Record<string, string>): { can: boolean; refund: boolean; note: string } {
  const limitHours = Number(settings.REFUND_LIMIT_HOURS), start = useStart(o, settings)
  if (o.res_status === 'CANCELLED') return { can: false, refund: false, note: '' }
  if (o.status === 'PENDING') return { can: true, refund: false, note: '입금 전이라 바로 취소됩니다.' }
  if (o.status !== 'CLAIMED' && o.status !== 'PAID') return { can: false, refund: false, note: '' }
  if (!isShort(o) && o.status === 'CLAIMED' && o.start_at > today()) return { can: true, refund: o.amount > 0, note: '입금 내역을 확인한 뒤 전액 환불합니다.' }
  if (!isShort(o)) return { can: false, refund: false, note: '이용권 중도 해지는 직원에게 문의해 주세요.' }
  if (start <= now()) return { can: false, refund: false, note: '이용이 시작된 예약은 취소할 수 없습니다.' }
  return refundable(start, limitHours)
    ? { can: true, refund: o.amount > 0, note: `이용 ${limitHours}시간 전까지는 전액 환불합니다.${o.status === 'CLAIMED' ? ' 입금 내역을 확인한 뒤 보내 드립니다.' : ''}` }
    : { can: true, refund: false, note: `이용 시작까지 ${limitHours}시간이 남지 않아 취소해도 환불되지 않습니다.` }
}

customer.get('/orders/:id', async (c) => {
  await expireOrders(c.env, waiter(c))
  const o = await ownOrder(c)
  const s = await getSettings(c.env.DB)
  return c.json({
    order: o, cancel: cancelRule(o, s),
    bank: { name: s.BANK_NAME, account: s.BANK_ACCOUNT, holder: s.BANK_HOLDER },
  })
})

/** "입금했어요": 자동취소를 멈추고 직원 확인을 기다린다 */
customer.post('/orders/:id/claim', async (c) => {
  const o = await ownOrder(c)
  await limitTry(c, `claim:${o.user_id}`)
  const at = now(), db = c.env.DB
  // 자동취소를 멈춘 주문(공기계 끊김, 직원 확인 대기)은 기한이 지났어도 받는다
  const held = (await holdCancel(db, at)) || (await waitingForStaff(db, at)).includes(o.order_id)
  await runChecked(c, [
    db.prepare(`UPDATE orders SET status = 'CLAIMED', claimed_at = ?1 WHERE order_id = ?2 AND status = 'PENDING' AND (due_at > ?1 OR ?3)`).bind(at, o.order_id, held ? 1 : 0),
    notiStaff(db, 'DEPOSIT_CLAIMED', '입금 확인 요청', `${c.get('user').name} 님이 ${o.amount.toLocaleString('ko-KR')}원 입금을 알렸습니다. (${describe(o)})`),
  ], '입금기한이 지났거나 이미 처리된 신청입니다.')
  return c.json({ ok: true })
})

async function readAccount(c: Ctx, b: Body) {
  const bank = text(b, 'bank_name', '은행', 30), holder = text(b, 'holder_name', '예금주', 30)
  const no = text(b, 'account_no', '계좌번호', 30).replace(/[\s-]/g, '')
  if (!/^\d{6,20}$/.test(no)) throw new ApiError(400, '계좌번호는 숫자로 입력해 주세요.')
  return { bank, holder, no, enc: await encryptAccount(no, c.env.ACCOUNT_KEY) }
}

customer.post('/orders/:id/cancel', async (c) => {
  const o = await ownOrder(c)
  await limitTry(c, `cancel:${o.user_id}`)
  const b = await readBody(c)
  const rule = cancelRule(o, await getSettings(c.env.DB))
  if (!rule.can) throw new ApiError(409, rule.note || '취소할 수 없는 상태입니다.')
  // 화면을 열어 둔 사이 24시간이 지나 환불 여부가 바뀌었으면 다시 확인받는다
  if (b.expect_refund !== rule.refund) throw new ApiError(409, '환불 조건이 바뀌었습니다. 새로고침 후 다시 확인해 주세요.')
  await cancelOrder(c, o, {
    by: 'CUSTOMER', actorId: c.get('user').user_id, refundAmount: rule.refund ? o.amount : 0,
    account: rule.refund ? await readAccount(c, b) : null,
  })
  return c.json({ ok: true })
})

/** 직원이 취소한 경우 등 환불계좌를 나중에 입력하거나 바꿈. 이미 있던 계좌를 바꾸면 본인과 직원에게 알린다 */
customer.put('/orders/:id/refund-account', async (c) => {
  const o = await ownOrder(c), db = c.env.DB
  await limitTry(c, `account:${o.user_id}`)
  const a = await readAccount(c, await readBody(c))
  const r = await one<{ refund_id: number; bank_name: string | null; account_enc: string | null }>(db,
    `SELECT refund_id, bank_name, account_enc FROM refunds WHERE order_id = ? AND status = 'WAIT'`, o.order_id)
  if (!r) throw new ApiError(409, '환불 대기 중인 신청이 아닙니다.')
  const after = maskAccount(a.bank, a.no)
  await runChecked(c, [
    db.prepare(`UPDATE refunds SET bank_name = ?, account_enc = ?, holder_name = ? WHERE refund_id = ? AND status = 'WAIT' AND account_enc IS ?`)
      .bind(a.bank, a.enc, a.holder, r.refund_id, r.account_enc),
    audit(db, o.user_id, '환불계좌입력', 'refunds', r.refund_id, `고객이 ${r.account_enc ? '변경' : '입력'}: ${await maskSaved(r, c.env.ACCOUNT_KEY)} → ${after}`),
    ...(r.account_enc ? [
      notiUser(db, o.user_id, 'REFUND_ACCOUNT', '환불계좌가 변경되었습니다', `${describe(o)} 건의 환불계좌가 ${after}(으)로 바뀌었습니다. 직접 바꾸신 것이 아니라면 바로 문의해 주세요.`),
      notiStaff(db, 'REFUND_ACCOUNT', '고객이 환불계좌를 바꿨습니다', `${o.user_name} 님, ${describe(o)}: ${after}. 송금 전에 계좌를 다시 확인해 주세요.`),
    ] : []),
  ])
  return c.json({ ok: true })
})

customer.get('/notifications', async (c) => c.json({
  list: await all(c.env.DB, 'SELECT noti_id, noti_type, title, body, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY noti_id DESC LIMIT 100', c.get('user').user_id),
}))
customer.get('/notifications/unread', async (c) => c.json(
  await one(c.env.DB, 'SELECT count(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', c.get('user').user_id)))
customer.post('/notifications/read', async (c) => {
  await c.env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').bind(now(), c.get('user').user_id).run()
  return c.json({ ok: true })
})

/** 앱 푸시 토큰. 같은 기기에서 다른 계정으로 로그인하면 새 계정으로 옮긴다 */
customer.post('/devices', async (c) => {
  const token = text(await readBody(c), 'token', '토큰', 500)
  const id = c.get('user').user_id, db = c.env.DB
  await db.batch([
    db.prepare(`INSERT INTO device_tokens (token, user_id, platform, updated_at) VALUES (?1, ?2, 'ANDROID', ?3)
      ON CONFLICT (token) DO UPDATE SET user_id = ?2, updated_at = ?3`).bind(token, id, now()),
    // 계정당 최근 기기 5대만 유지. 방금 등록한 기기는 항상 남긴다
    db.prepare(`DELETE FROM device_tokens WHERE user_id = ?1 AND token <> ?2 AND token NOT IN
      (SELECT token FROM device_tokens WHERE user_id = ?1 AND token <> ?2 ORDER BY updated_at DESC, rowid DESC LIMIT 4)`).bind(id, token),
  ])
  return c.json({ ok: true })
})
customer.delete('/devices', async (c) => {
  await c.env.DB.prepare('DELETE FROM device_tokens WHERE token = ? AND user_id = ?').bind(text(await readBody(c), 'token', '토큰', 500), c.get('user').user_id).run()
  return c.json({ ok: true })
})

customer.get('/notices', async (c) => c.json({
  list: await all(c.env.DB, `SELECT notice_id, title, pin_yn, created_at FROM notices WHERE use_yn = 'Y' ORDER BY pin_yn DESC, notice_id DESC LIMIT 100`),
}))
customer.get('/notices/:id', async (c) => {
  const n = await one(c.env.DB, `SELECT notice_id, title, content, pin_yn, created_at FROM notices WHERE notice_id = ? AND use_yn = 'Y'`, idParam(c))
  if (!n) throw new ApiError(404, '공지를 찾을 수 없습니다.')
  return c.json(n)
})
