import { Hono } from 'hono'
import { ApiError, type AppEnv, type Ctx } from '../env.ts'
import { clearTries, requireRole } from '../lib/auth.ts'
import { decryptAccount, encryptAccount, hashPassword, maskAccount, maskSaved, sha256, tempPassword } from '../lib/crypto.ts'
import { abortIfNone, all, audit, getSettings, isUnique, notiUser, one, runChecked, waiter } from '../lib/db.ts'
import { attachSuggested } from '../lib/deposits.ts'
import { filters, like, likeTel, paged } from '../lib/list.ts'
import { cancelOrder, confirmStmts, describe, expireOrders, findOrder, isShort, ORDER_SQL, refundable, refundStmts, useStart, type OrderRow } from '../lib/orders.ts'
import { addDays, hourAt, isDate, now, today } from '../lib/time.ts'
import { date, dateTime, idParam, int, loginId, optText, password, phone, pick, readBody, text, yn, type Body } from '../lib/validate.ts'
import { isGone, withdraw } from '../lib/withdraw.ts'
import { bankAdmin } from './bankadmin.ts'

/** 직원·최종관리자 API. 최종관리자 전용은 라우트마다 owner를 붙인다 */
export const admin = new Hono<AppEnv>()
admin.use('*', requireRole('STAFF', 'ADMIN'))
const owner = requireRole('ADMIN')
admin.route('/', bankAdmin)
const uid = (c: Ctx) => c.get('user').user_id

// ── 대시보드 ─────────────────────────────────────────
admin.get('/dashboard', async (c) => {
  await expireOrders(c.env, waiter(c))
  const db = c.env.DB, day = today(), month = day.slice(0, 7)
  const [sum, todayList] = await Promise.all([
    one(db, `SELECT
      (SELECT count(*) FROM bookings WHERE status = 'CONFIRMED' AND start_at >= ?1 AND start_at < ?2)
        + (SELECT count(*) FROM passes p JOIN pass_products x ON x.product_id = p.product_id WHERE x.unit = 'DAY' AND p.status = 'ACTIVE' AND p.start_date = ?3) AS today_bookings,
      (SELECT count(*) FROM orders WHERE status = 'CLAIMED') AS claimed,
      (SELECT min(claimed_at) FROM orders WHERE status = 'CLAIMED') AS claimed_oldest,
      (SELECT count(*) FROM orders WHERE status = 'PENDING') AS pending,
      (SELECT count(*) FROM refunds WHERE status = 'WAIT') AS refund_wait,
      (SELECT min(created_at) FROM refunds WHERE status = 'WAIT') AS refund_oldest,
      (SELECT count(*) FROM bank_deposits WHERE match_status IN ('SUGGEST','UNMATCHED')) AS deposit_open,
      (SELECT count(*) FROM passes p JOIN pass_products x ON x.product_id = p.product_id WHERE x.unit = 'MONTH' AND p.status = 'ACTIVE' AND p.start_date <= ?3 AND p.end_date >= ?3) AS active_passes,
      (SELECT count(*) FROM inquiries WHERE status = 'NEW') AS inquiries,
      (SELECT min(created_at) FROM inquiries WHERE status = 'NEW') AS inquiry_oldest,
      -- 취소된 뒤 연결한 입금은 신청 금액과 다를 수 있어 실제 입금액으로 센다. 확정된 예약은 나눠 낸 경우가 있어 신청 금액으로 센다
      (SELECT COALESCE(sum(CASE WHEN COALESCE(b.cancelled_at, p.cancelled_at) <= o.confirmed_at THEN COALESCE(d.amount, o.amount) ELSE o.amount END), 0)
         FROM orders o LEFT JOIN bookings b ON b.order_id = o.order_id LEFT JOIN passes p ON p.order_id = o.order_id LEFT JOIN bank_deposits d ON d.order_id = o.order_id
        WHERE o.confirmed_at LIKE ?4) AS sales,
      (SELECT COALESCE(sum(r.amount), 0) FROM refunds r JOIN orders o ON o.order_id = r.order_id
        WHERE r.status = 'DONE' AND r.processed_at LIKE ?4 AND o.confirmed_at IS NOT NULL) AS refunds`,
      hourAt(day, 0), hourAt(day, 24), day, `${month}%`),
    // 회의실 예약과 오늘 하루 이용권
    all(db, `${ORDER_SQL} WHERE (b.status <> 'CANCELLED' AND b.start_at >= ?1 AND b.start_at < ?2) OR (pp.unit = 'DAY' AND p.status <> 'CANCELLED' AND p.start_date = ?3)
      ORDER BY b.start_at IS NULL, b.start_at, s.sort_no`, hourAt(day, 0), hourAt(day, 24), day),
  ])
  return c.json({ today: day, summary: sum, today_list: todayList })
})

// ── 예약·입금·환불 ───────────────────────────────────
admin.get('/orders', async (c) => {
  await expireOrders(c.env, waiter(c))
  const w: string[] = [], a: (string | number)[] = []
  const status = c.req.query('status'), type = c.req.query('type'), from = c.req.query('from'), to = c.req.query('to')
  if (status) { w.push(`o.status IN (SELECT value FROM json_each(?))`); a.push(JSON.stringify(status.split(','))) }
  if (type) { w.push('o.order_type = ?'); a.push(type) }
  if (isDate(from)) { w.push('COALESCE(b.start_at, p.start_date) >= ?'); a.push(from) }
  if (isDate(to)) { w.push('COALESCE(b.start_at, p.start_date) < ?'); a.push(addDays(to, 1)) }
  if (c.req.query('q')) {
    w.push(`(u.name LIKE ? ESCAPE '\\' OR o.depositor_name LIKE ? ESCAPE '\\' OR u.phone LIKE ? ESCAPE '\\')`)
    a.push(like(c), like(c), likeTel(c))
  }
  const sort = c.req.query('sort') === 'oldest' ? 'COALESCE(o.claimed_at, o.created_at)' : 'o.order_id DESC'
  return paged(c, `${ORDER_SQL} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY ${sort}`, ...a)
})

const theOrder = async (c: Ctx): Promise<OrderRow> => {
  const o = await findOrder(c.env.DB, idParam(c))
  if (!o) throw new ApiError(404, '주문을 찾을 수 없습니다.')
  return o
}

admin.get('/orders/:id', async (c) => {
  const o = await theOrder(c)
  const s = await getSettings(c.env.DB)
  return c.json({ order: o, refund_default: isShort(o) && o.status === 'PAID' && refundable(useStart(o, s), Number(s.REFUND_LIMIT_HOURS)) })
})

/** 입금 확인 → 예약 확정 */
admin.post('/orders/:id/confirm', async (c) => {
  const o = await theOrder(c)
  const db = c.env.DB
  await runChecked(c, [...confirmStmts(db, o, uid(c)), ...(await attachSuggested(db, o, uid(c), 'PAID', o.res_status === 'CANCELLED' ? 'CANCELLED' : o.order_type === 'BOOKING' ? 'CONFIRMED' : 'ACTIVE'))])
  return c.json({ ok: true })
})

/** 환불 없이 취소된 "입금했어요" 건에 실제 입금이 없었을 때 */
admin.post('/orders/:id/no-deposit', async (c) => {
  const o = await theOrder(c)
  if (o.res_status !== 'CANCELLED') throw new ApiError(409, '취소된 신청만 처리할 수 있습니다.')
  await runChecked(c, [
    c.env.DB.prepare(`UPDATE orders SET status = 'CANCELLED' WHERE order_id = ? AND status = 'CLAIMED'`).bind(o.order_id),
    audit(c.env.DB, uid(c), '입금없음종료', 'orders', o.order_id, 'CLAIMED → CANCELLED'),
  ])
  return c.json({ ok: true })
})

/** 직원 취소. refund_amount가 0이면 환불 없이 취소 */
admin.post('/orders/:id/cancel', async (c) => {
  const o = await theOrder(c)
  const refund = int(await readBody(c), 'refund_amount', '환불 금액', 0, o.amount)
  if (o.res_status === 'CANCELLED') throw new ApiError(409, '이미 취소된 신청입니다.')
  if (o.status === 'PENDING' && refund > 0) throw new ApiError(400, '입금 전 신청은 환불할 금액이 없습니다.')
  await cancelOrder(c, o, { by: 'ADMIN', actorId: uid(c), refundAmount: refund })
  return c.json({ ok: true })
})

/** 이미 취소된 주문의 환불 등록 (자동취소된 뒤 입금이 들어온 경우 등) */
admin.post('/orders/:id/refund', async (c) => {
  const o = await theOrder(c)
  const amount = int(await readBody(c), 'refund_amount', '환불 금액', 1, o.amount)
  if (o.res_status !== 'CANCELLED' || !['EXPIRED', 'CANCELLED', 'PAID'].includes(o.status)) throw new ApiError(409, '취소된 신청만 환불을 등록할 수 있습니다.')
  await runChecked(c, [...refundStmts(c.env.DB, o, amount, uid(c)), ...(await attachSuggested(c.env.DB, o, uid(c), 'REFUND_WAIT', o.res_status))])
  return c.json({ ok: true })
})

admin.get('/refunds', async (c) => {
  const status = c.req.query('status') === 'DONE' ? 'DONE' : 'WAIT'
  return paged(c, `${ORDER_SQL} WHERE r.status = ? ORDER BY r.refund_id DESC`, status)
})

const theRefund = async (c: Ctx) => {
  const r = await one<{ refund_id: number; order_id: number; amount: number; bank_name: string | null; account_enc: string | null; holder_name: string | null; status: string }>(
    c.env.DB, 'SELECT * FROM refunds WHERE refund_id = ?', idParam(c))
  if (!r) throw new ApiError(404, '환불 내역을 찾을 수 없습니다.')
  return r
}

/** 환불계좌는 볼 때만 복호화하고, 누가 봤는지 남긴다 */
admin.get('/refunds/:id/account', async (c) => {
  const r = await theRefund(c)
  if (!r.account_enc) return c.json({ bank_name: null, account_no: null, holder_name: null })
  const no = await decryptAccount(r.account_enc, c.env.ACCOUNT_KEY)
  await c.env.DB.prepare(`INSERT INTO audit_logs (user_id, action, target_table, target_id, created_at) VALUES (?, '환불계좌조회', 'refunds', ?, ?)`)
    .bind(uid(c), String(r.refund_id), now()).run()
  return c.json({ bank_name: r.bank_name, account_no: no, holder_name: r.holder_name, version: sha256(r.account_enc) })
})

/** 고객이 전화 등으로 알려 준 계좌를 직원이 대신 입력. 고객에게 알리고 변경 전·후를 이력에 남긴다 */
admin.put('/refunds/:id/account', async (c) => {
  const r = await theRefund(c)
  const b = await readBody(c), db = c.env.DB
  const bank = text(b, 'bank_name', '은행', 30), holder = text(b, 'holder_name', '예금주', 30)
  const no = text(b, 'account_no', '계좌번호', 30).replace(/[\s-]/g, '')
  if (!/^\d{6,20}$/.test(no)) throw new ApiError(400, '계좌번호는 숫자로 입력해 주세요.')
  const before = await maskSaved(r, c.env.ACCOUNT_KEY)
  const after = maskAccount(bank, no)
  const o = (await findOrder(db, r.order_id))!
  await runChecked(c, [
    // 그 사이 고객이 계좌를 바꿨으면 이력의 "변경 전"이 틀리므로 0건 처리
    db.prepare(`UPDATE refunds SET bank_name = ?, account_enc = ?, holder_name = ? WHERE refund_id = ? AND status = 'WAIT' AND account_enc IS ?`)
      .bind(bank, await encryptAccount(no, c.env.ACCOUNT_KEY), holder, r.refund_id, r.account_enc),
    audit(db, uid(c), '환불계좌입력', 'refunds', r.refund_id, `${before} → ${after}`),
    notiUser(db, o.user_id, 'REFUND_ACCOUNT', '환불계좌가 변경되었습니다', `직원이 ${describe(o)} 건의 환불계좌를 ${after}(으)로 입력했습니다. 요청하신 적이 없다면 바로 문의해 주세요.`),
  ])
  return c.json({ ok: true })
})

/**
 * 송금을 마친 뒤 완료 처리. 직원이 입금을 확인한 적 없는 주문은 deposit_checked가 있어야 한다.
 * account_version은 직원이 본 계좌의 버전. 보는 사이 고객이 계좌를 바꿨으면 거부해서 다시 확인하게 한다
 */
admin.post('/refunds/:id/done', async (c) => {
  const r = await theRefund(c)
  const b = await readBody(c), checked = b.deposit_checked === true
  if (!r.account_enc) throw new ApiError(409, '환불계좌가 아직 입력되지 않았습니다.')
  if (b.account_version !== sha256(r.account_enc)) throw new ApiError(409, '환불계좌가 바뀌었습니다. 송금한 계좌와 같은지 다시 확인해 주세요.')
  const db = c.env.DB, at = now()
  const o = (await findOrder(db, r.order_id))!
  if (!o.confirmed_at && !checked) throw new ApiError(409, '입금을 확인한 적이 없는 주문입니다. 통장에서 입금을 먼저 확인해 주세요.')
  await runChecked(c, [
    db.prepare(`UPDATE refunds SET status = 'DONE', processed_by = ?, processed_at = ? WHERE refund_id = ? AND status = 'WAIT' AND account_enc IS ?`).bind(uid(c), at, r.refund_id, r.account_enc),
    // 입금 확인자도 함께 기록해야 매출(입금 - 환불)이 맞는다. 공기계가 자동 확정한 주문은 확인자를 비워 둔다
    db.prepare(`UPDATE orders SET status = 'REFUNDED', confirmed_by = CASE WHEN confirm_method = 'AUTO' THEN confirmed_by ELSE COALESCE(confirmed_by, ?) END, confirmed_at = COALESCE(confirmed_at, ?)
      WHERE order_id = ? AND changes() > 0`).bind(uid(c), at, r.order_id),
    audit(db, uid(c), '환불완료', 'refunds', r.refund_id, `주문 ${r.order_id}, ${r.amount}원${o.confirmed_at ? '' : ', 통장 입금 확인함'}`),
    notiUser(db, o.user_id, 'REFUNDED', '환불이 완료되었습니다', `${describe(o)} 건 ${r.amount.toLocaleString('ko-KR')}원을 보냈습니다.`),
    ...(await attachSuggested(db, o, uid(c), 'REFUNDED', o.res_status)),
  ])
  return c.json({ ok: true })
})

/** 통장에 입금이 없었던 건. 직원이 입금을 확인한 적 없는 주문만 가능 */
admin.post('/refunds/:id/void', async (c) => {
  const r = await theRefund(c)
  const db = c.env.DB
  const o = (await findOrder(db, r.order_id))!
  if (o.confirmed_at) throw new ApiError(409, '입금이 확인된 주문은 환불해야 합니다.')
  await runChecked(c, [
    // 조회한 뒤 다른 직원이 입금을 연결했으면 0건이 되도록 입금 확인 여부도 함께 본다
    db.prepare(`DELETE FROM refunds WHERE refund_id = ? AND status = 'WAIT' AND (SELECT confirmed_at FROM orders o WHERE o.order_id = refunds.order_id) IS NULL`).bind(r.refund_id),
    db.prepare(`UPDATE orders SET status = 'CANCELLED' WHERE order_id = ? AND changes() > 0`).bind(r.order_id),
    audit(db, uid(c), '입금없음종료', 'orders', r.order_id, `환불 ${r.amount}원 취소`),
    notiUser(db, o.user_id, 'CANCELLED', '입금 내역이 없어 종료했습니다', `${describe(o)} 건의 입금이 확인되지 않아 환불 없이 취소로 마쳤습니다.`),
  ])
  return c.json({ ok: true })
})

// ── 달력 ─────────────────────────────────────────────
admin.get('/calendar', async (c) => {
  const from = c.req.query('from'), to = c.req.query('to')
  if (!isDate(from) || !isDate(to) || to > addDays(from, 45)) throw new ApiError(400, '조회 기간을 확인해 주세요.')
  const end = addDays(to, 1)
  const [bookings, day_passes, closures] = await Promise.all([
    all(c.env.DB, `${ORDER_SQL} WHERE b.status <> 'CANCELLED' AND b.start_at >= ? AND b.start_at < ? ORDER BY b.start_at, s.sort_no`, from, end),
    all(c.env.DB, `${ORDER_SQL} WHERE pp.unit = 'DAY' AND p.status <> 'CANCELLED' AND p.start_date BETWEEN ? AND ? ORDER BY p.start_date, s.sort_no`, from, to),
    all(c.env.DB, `SELECT x.*, s.name AS space_name FROM space_closures x JOIN spaces s ON s.space_id = x.space_id WHERE x.start_at < ? AND x.end_at > ? ORDER BY x.start_at`, `${end} 00:00:00`, `${from} 00:00:00`),
  ])
  return c.json({ bookings, day_passes, closures })
})

// ── 좌석 이용권 ────────────────────────────────────────
admin.get('/passes', async (c) => {
  const day = today(), soon = addDays(day, Number((await getSettings(c.env.DB)).PASS_REMIND_DAYS))
  const conds = filters({
    ACTIVE: `p.status = 'ACTIVE' AND p.end_date >= '${day}'`,
    ENDING: `p.status = 'ACTIVE' AND pp.unit = 'MONTH' AND p.end_date BETWEEN '${day}' AND '${soon}'`,
    ENDED: `p.status = 'ACTIVE' AND p.end_date < '${day}'`,
    HOLD: `p.status = 'HOLD'`,
    CANCELLED: `p.status = 'CANCELLED'`,
  })
  const cond = conds(c.req.query('state')), unit = filters({ DAY: `pp.unit = 'DAY'`, MONTH: `pp.unit = 'MONTH'` })(c.req.query('unit'))
  return paged(c, `${ORDER_SQL} WHERE o.order_type = 'PASS' AND ${cond} AND ${unit} ORDER BY p.end_date, o.order_id`)
})

// ── 공간·등급·요금 ───────────────────────────────────
admin.get('/spaces', async (c) => {
  const db = c.env.DB
  const [list, grades, branches] = await Promise.all([
    all(db, `SELECT s.*, g.name AS grade_name, b.name AS branch_name FROM spaces s JOIN branches b ON b.branch_id = s.branch_id
      LEFT JOIN seat_grades g ON g.grade_id = s.grade_id ORDER BY s.space_type, s.sort_no, s.space_id`),
    all(db, 'SELECT * FROM seat_grades ORDER BY sort_no, grade_id'),
    all(db, 'SELECT * FROM branches ORDER BY branch_id'),
  ])
  return c.json({ list, grades, branches })
})

/** 지점 이름과 주소. 고객의 오시는 길에 나온다 */
admin.put('/branches/:id', owner, async (c) => {
  const id = idParam(c), b = await readBody(c), db = c.env.DB
  const name = text(b, 'name', '지점명', 50), address = optText(b, 'address', '주소', 200)
  if (!(await one(db, 'SELECT 1 FROM branches WHERE branch_id = ?', id))) throw new ApiError(404, '지점을 찾을 수 없습니다.')
  await runChecked(c, [
    db.prepare('UPDATE branches SET name = ?, address = ? WHERE branch_id = ?').bind(name, address, id),
    audit(db, uid(c), '지점수정', 'branches', id, `${name}, ${address ?? '주소 없음'}`),
  ])
  return c.json({ ok: true })
})

async function spaceValues(c: Ctx, b: Body) {
  const room = b.space_type === 'ROOM'
  if (!room && b.space_type !== 'SEAT') throw new ApiError(400, '공간 종류를 선택해 주세요.')
  const v = [
    int(b, 'branch_id', '지점', 1), room ? 'ROOM' : 'SEAT', text(b, 'name', '공간명', 50), int(b, 'capacity', '정원', 1, 1000),
    room ? int(b, 'hourly_price', '시간당 요금', 1) : null,
    room && b.day_price !== null && b.day_price !== undefined ? int(b, 'day_price', '1일권 요금', 1) : null,
    room ? null : int(b, 'grade_id', '좌석 등급', 1),
    imagePath(b, 'space'), optText(b, 'description', '설명', 500), int(b, 'sort_no', '정렬순서', 0, 9999), yn(b, 'use_yn'),
  ]
  if (!(await one(c.env.DB, 'SELECT 1 FROM branches WHERE branch_id = ?', v[0]))) throw new ApiError(400, '지점을 확인해 주세요.')
  if (!room && !(await one(c.env.DB, 'SELECT 1 FROM seat_grades WHERE grade_id = ?', v[6]))) throw new ApiError(400, '좌석 등급을 확인해 주세요.')
  return v
}

function imagePath(b: Body, kind: 'space' | 'popup'): string | null {
  const v = optText(b, 'image_path', '사진', 200)
  if (v && !new RegExp(`^${kind}/[0-9a-f-]{36}\\.(webp|jpg|png)$`).test(v)) throw new ApiError(400, '사진을 다시 올려 주세요.')
  return v
}

admin.post('/spaces', owner, async (c) => {
  const v = await spaceValues(c, await readBody(c))
  await runChecked(c, [
    c.env.DB.prepare(`INSERT INTO spaces (branch_id, space_type, name, capacity, hourly_price, day_price, grade_id, image_path, description, sort_no, use_yn)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(...v),
    audit(c.env.DB, uid(c), '공간등록', 'spaces', String(v[2])),
  ])
  return c.json({ ok: true }, 201)
})

admin.put('/spaces/:id', owner, async (c) => {
  const id = idParam(c), v = await spaceValues(c, await readBody(c))
  const old = await one<{ space_type: string }>(c.env.DB, 'SELECT space_type FROM spaces WHERE space_id = ?', id)
  if (!old) throw new ApiError(404, '공간을 찾을 수 없습니다.')
  if (old.space_type !== v[1]) throw new ApiError(400, '공간 종류는 바꿀 수 없습니다. 새로 등록해 주세요.')
  await runChecked(c, [
    c.env.DB.prepare(`UPDATE spaces SET branch_id = ?, space_type = ?, name = ?, capacity = ?, hourly_price = ?, day_price = ?, grade_id = ?,
      image_path = ?, description = ?, sort_no = ?, use_yn = ? WHERE space_id = ?`).bind(...v, id),
    audit(c.env.DB, uid(c), '공간수정', 'spaces', id, `시간당 ${v[4] ?? '-'}, 1일권 ${v[5] ?? '-'}, 사용 ${v[10]}`),
  ])
  return c.json({ ok: true })
})

admin.post('/grades', owner, async (c) => saveGrade(c, null))
admin.put('/grades/:id', owner, async (c) => saveGrade(c, idParam(c)))
async function saveGrade(c: Ctx, id: number | null) {
  const b = await readBody(c)
  const v = [text(b, 'name', '등급명', 50), int(b, 'sort_no', '정렬순서', 0, 9999), yn(b, 'use_yn')]
  const db = c.env.DB
  try {
    await runChecked(c, [
      id ? db.prepare('UPDATE seat_grades SET name = ?, sort_no = ?, use_yn = ? WHERE grade_id = ?').bind(...v, id)
        : db.prepare('INSERT INTO seat_grades (name, sort_no, use_yn) VALUES (?, ?, ?)').bind(...v),
      audit(db, uid(c), id ? '등급수정' : '등급등록', 'seat_grades', id ?? String(v[0])),
    ])
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, '이미 있는 등급명입니다.')
    throw e
  }
  return c.json({ ok: true })
}

admin.get('/products', async (c) => c.json({
  list: await all(c.env.DB, `SELECT p.*, g.name AS grade_name FROM pass_products p JOIN seat_grades g ON g.grade_id = p.grade_id ORDER BY g.sort_no, g.grade_id, p.unit, p.months, p.product_id`),
}))
admin.post('/products', owner, async (c) => saveProduct(c, null))
admin.put('/products/:id', owner, async (c) => saveProduct(c, idParam(c)))
async function saveProduct(c: Ctx, id: number | null) {
  const b = await readBody(c), db = c.env.DB
  const grade = int(b, 'grade_id', '좌석 등급', 1), unit = b.unit === undefined ? 'MONTH' : pick(b, 'unit', '기간 단위', ['DAY', 'MONTH'] as const)
  const months = unit === 'DAY' ? 1 : int(b, 'months', '개월수', 1, 24)
  if (id) {
    const old = await one<{ unit: string }>(db, 'SELECT unit FROM pass_products WHERE product_id = ?', id)
    if (!old) throw new ApiError(404, '요금을 찾을 수 없습니다.')
    // 이미 판 이용권의 표시와 취소 규칙이 함께 바뀌므로 막는다
    if (old.unit !== unit) throw new ApiError(400, '하루와 월 단위는 서로 바꿀 수 없습니다. 새로 등록해 주세요.')
  }
  if (!(await one(db, 'SELECT 1 FROM seat_grades WHERE grade_id = ?', grade))) throw new ApiError(400, '좌석 등급을 확인해 주세요.')
  const v = [grade, text(b, 'name', '상품명', 50), months, int(b, 'price', '요금', 1), yn(b, 'use_yn'), unit]
  try {
    await runChecked(c, [
      id ? db.prepare('UPDATE pass_products SET grade_id = ?, name = ?, months = ?, price = ?, use_yn = ?, unit = ? WHERE product_id = ?').bind(...v, id)
        : db.prepare('INSERT INTO pass_products (grade_id, name, months, price, use_yn, unit) VALUES (?, ?, ?, ?, ?, ?)').bind(...v),
      audit(db, uid(c), id ? '이용권요금수정' : '이용권요금등록', 'pass_products', id ?? String(v[1]), `${v[1]} ${v[3]}원`),
    ])
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, '같은 등급과 기간으로 판매 중인 요금이 이미 있습니다.')
    throw e
  }
  return c.json({ ok: true })
}

// ── 휴무·점검 ────────────────────────────────────────
admin.get('/closures', async (c) => paged(c, `SELECT x.*, s.name AS space_name FROM space_closures x JOIN spaces s ON s.space_id = x.space_id ORDER BY x.start_at DESC`))
admin.post('/closures', async (c) => {
  const b = await readBody(c), db = c.env.DB
  const space = int(b, 'space_id', '공간', 1), start = dateTime(b, 'start_at', '시작'), end = dateTime(b, 'end_at', '종료')
  if (end <= start) throw new ApiError(400, '종료 일시는 시작보다 뒤여야 합니다.')
  if (!(await one(db, 'SELECT 1 FROM spaces WHERE space_id = ?', space))) throw new ApiError(400, '공간을 확인해 주세요.')
  await runChecked(c, [
    db.prepare('INSERT INTO space_closures (space_id, start_at, end_at, reason) VALUES (?, ?, ?, ?)').bind(space, start, end, optText(b, 'reason', '사유', 200)),
    audit(db, uid(c), '휴무등록', 'space_closures', space, `${start} ~ ${end}`),
  ])
  // 이미 잡힌 예약은 자동으로 취소하지 않고 건수를 알려 준다
  const n = await one<{ n: number }>(db, `SELECT
    (SELECT count(*) FROM bookings WHERE space_id = ?1 AND status <> 'CANCELLED' AND start_at < ?3 AND end_at > ?2) +
    (SELECT count(*) FROM passes WHERE space_id = ?1 AND status <> 'CANCELLED' AND start_date || ' 00:00:00' < ?3 AND end_date || ' 24:00:00' > ?2) AS n`, space, start, end)
  return c.json({ overlapped: n!.n }, 201)
})
admin.delete('/closures/:id', async (c) => {
  await runChecked(c, [
    c.env.DB.prepare('DELETE FROM space_closures WHERE closure_id = ?').bind(idParam(c)),
    audit(c.env.DB, uid(c), '휴무삭제', 'space_closures', idParam(c)),
  ])
  return c.json({ ok: true })
})

// ── 고객·직원 ────────────────────────────────────────
const USER_COLS = 'user_id, email, name, phone, role, status, must_change_pw, created_at, updated_at'
/** 회원 검색: user_id(정확히 일치), 아이디·이메일, 이름, 휴대폰. 직원에게는 고객만 보인다 */
admin.get('/users', async (c) => {
  const role = c.get('user').role === 'ADMIN' ? (c.req.query('role') ?? '') : 'CUSTOMER'
  return paged(c, `SELECT ${USER_COLS} FROM users WHERE (?2 = '' OR role = ?2) AND (?3 = '' OR status = ?3)
    AND (name LIKE ?1 ESCAPE '\\' OR email LIKE ?1 ESCAPE '\\' OR phone LIKE ?4 ESCAPE '\\' OR CAST(user_id AS TEXT) = ?5)
    ORDER BY CAST(user_id AS TEXT) = ?5 DESC, user_id DESC`, like(c), role, c.req.query('status') ?? '', likeTel(c), (c.req.query('q') ?? '').trim())
})
admin.get('/staff', owner, async (c) => c.json({ list: await all(c.env.DB, `SELECT ${USER_COLS} FROM users WHERE role IN ('STAFF','ADMIN') ORDER BY role, user_id`) }))

admin.post('/staff', owner, async (c) => {
  const b = await readBody(c), pw = tempPassword()
  const mail = loginId(b)
  try {
    await runChecked(c, [
      c.env.DB.prepare(`INSERT INTO users (email, password_hash, name, phone, role, must_change_pw, created_at) VALUES (?, ?, ?, ?, 'STAFF', 'Y', ?)`)
        .bind(mail, await hashPassword(pw), text(b, 'name', '이름', 50), phone(b), now()),
      // 이력은 지우지 않으므로 아이디 대신 방금 저장한 user_id를 남긴다
      c.env.DB.prepare(`INSERT INTO audit_logs (user_id, action, target_table, target_id, created_at) SELECT ?, '직원등록', 'users', CAST(last_insert_rowid() AS TEXT), ? WHERE changes() > 0`).bind(uid(c), now()),
    ])
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, '이미 있는 아이디입니다.')
    throw e
  }
  return c.json({ temp_password: pw }, 201)
})

/** 직원은 고객만, 최종관리자는 고객과 직원을 관리. 최종관리자 계정은 대상이 아님 */
async function targetUser(c: Ctx) {
  const id = idParam(c)
  const t = await one<{ role: string }>(c.env.DB, 'SELECT role FROM users WHERE user_id = ?', id)
  const roles = c.get('user').role === 'ADMIN' ? ['CUSTOMER', 'STAFF'] : ['CUSTOMER']
  if (!t || !roles.includes(t.role)) throw new ApiError(404, '관리할 수 있는 계정이 아닙니다.')
  return { id, ...t }
}

/**
 * 회원 정보 수정. 보낸 항목만 바꾸고, 아이디와 수정일자는 바꿀 수 없다.
 * 직원은 고객만, 최종관리자는 모두. 역할은 최종관리자만 바꾼다.
 * 본인의 역할·상태는 못 바꾸므로 최종관리자가 한 명도 남지 않는 일은 없다.
 * 상태를 탈퇴로 보내면 탈퇴 처리(lib/withdraw.ts)를 하며 되돌릴 수 없다.
 */
admin.put('/users/:id', async (c) => {
  const id = idParam(c), db = c.env.DB, me = c.get('user'), isOwner = me.role === 'ADMIN', self = id === me.user_id
  const old = await one<Record<string, string>>(db, 'SELECT email, name, phone, role, status, created_at FROM users WHERE user_id = ?', id)
  if (!old || (!isOwner && old.role !== 'CUSTOMER')) throw new ApiError(404, '관리할 수 있는 계정이 아닙니다.')
  if (!isOwner && old.status === 'LEFT') throw new ApiError(403, '탈퇴한 회원은 최종관리자만 수정할 수 있습니다.')
  if (isGone(old.email)) throw new ApiError(409, '탈퇴 처리가 끝난 회원은 수정할 수 없습니다.')
  const b = await readBody(c), set: Record<string, string> = {}, log: string[] = []
  if (b.status === 'LEFT' && old.status !== 'LEFT') {
    if (self) throw new ApiError(400, '본인의 역할과 상태는 바꿀 수 없습니다.')
    if (Object.keys(b).length > 1) throw new ApiError(400, '탈퇴 처리는 다른 항목과 함께 저장할 수 없습니다.')
    await withdraw(c, { user_id: id, email: old.email, role: old.role, status: old.status }, me)
    return c.json({ ok: true })
  }
  const change = (col: string, label: string, v: string, detail = label) => { if (v !== old[col]) { set[col] = v; log.push(detail) } }

  if (b.name !== undefined) change('name', '이름', text(b, 'name', '이름', 50))
  if (b.phone !== undefined) change('phone', '휴대폰', phone(b))
  if (b.created_at !== undefined) {
    const day = date(b, 'created_at', '가입일')
    if (day > today()) throw new ApiError(400, '가입일은 오늘까지 입력할 수 있습니다.')
    change('created_at', '가입일', day + old.created_at.slice(10))
  }
  if (b.status !== undefined) { const v = pick(b, 'status', '상태', ['ACTIVE', 'BLOCKED', 'LEFT']); change('status', '상태', v, `상태 ${old.status} → ${v}`) }
  if (b.role !== undefined) { const v = pick(b, 'role', '역할', ['CUSTOMER', 'STAFF', 'ADMIN']); change('role', '역할', v, `역할 ${old.role} → ${v}`) }
  if (set.role && !isOwner) throw new ApiError(403, '역할은 최종관리자만 바꿀 수 있습니다.')
  const newPw = b.password !== undefined
  if (self && (set.role || set.status)) throw new ApiError(400, '본인의 역할과 상태는 바꿀 수 없습니다.')
  if (newPw) {
    set.password_hash = await hashPassword(password(b, 'password'))
    if (!self) set.must_change_pw = 'Y' // 남이 정한 비밀번호는 첫 로그인 때 본인이 바꾼다
    log.push('비밀번호')
  }
  if (!log.length) throw new ApiError(400, '바뀐 내용이 없습니다.')

  const cols = Object.keys(set) // 위에서 정한 컬럼 이름만 들어간다
  const logout = newPw || set.role || (set.status && set.status !== 'ACTIVE')
  await runChecked(c, [
    // 그 사이 대상의 역할이나 상태가 바뀌었거나 내 권한이 없어졌으면 0건
    db.prepare(`UPDATE users SET ${cols.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE user_id = ? AND role = ? AND status = ?
      AND EXISTS (SELECT 1 FROM users m WHERE m.user_id = ? AND m.role = ? AND m.status = 'ACTIVE')`)
      .bind(...Object.values(set), now(), id, old.role, old.status, me.user_id, me.role),
    abortIfNone(db),
    audit(db, me.user_id, '회원수정', 'users', id, log.join(', ')),
    // 본인이 바꿨으면 지금 쓰는 로그인만 남긴다
    ...(logout ? [db.prepare('DELETE FROM user_sessions WHERE user_id = ? AND token_hash <> ?').bind(id, self ? c.get('tokenHash') : ''), db.prepare('DELETE FROM device_tokens WHERE user_id = ?').bind(id)] : []),
    ...(newPw ? [clearTries(db, old.email, id)] : []),
  ])
  return c.json({ ok: true })
})

admin.put('/users/:id/status', async (c) => {
  const { id, role } = await targetUser(c), db = c.env.DB
  const st = (await readBody(c)).status === 'BLOCKED' ? 'BLOCKED' : 'ACTIVE'
  await runChecked(c, [
    db.prepare(`UPDATE users SET status = ?, updated_at = ? WHERE user_id = ? AND status <> 'LEFT' AND role = ?`).bind(st, now(), id, role), // 그 사이 역할이 바뀌었으면 0건
    abortIfNone(db),
    audit(db, uid(c), st === 'BLOCKED' ? '이용정지' : '정지해제', 'users', id),
    db.prepare(`DELETE FROM user_sessions WHERE user_id = ? AND ? = 'BLOCKED'`).bind(id, st),
    db.prepare(`DELETE FROM device_tokens WHERE user_id = ? AND ? = 'BLOCKED'`).bind(id, st),
  ])
  return c.json({ ok: true })
})

/**
 * 비밀번호를 아이디와 같은 값으로 리셋. 첫 로그인 때 본인이 바꿔야 다른 기능을 쓸 수 있다([오픈 전 주석] 지금은 강제하지 않음).
 * 직원은 고객만, 최종관리자는 본인을 뺀 모두
 */
admin.post('/users/:id/reset-password', async (c) => {
  const id = idParam(c), db = c.env.DB, me = c.get('user')
  const t = await one<{ role: string; email: string }>(db, 'SELECT role, email FROM users WHERE user_id = ?', id)
  if (!t || (me.role !== 'ADMIN' && t.role !== 'CUSTOMER')) throw new ApiError(404, '관리할 수 있는 계정이 아닙니다.')
  if (id === me.user_id) throw new ApiError(400, '본인 비밀번호는 내 정보에서 바꿔 주세요.')
  await runChecked(c, [
    db.prepare(`UPDATE users SET password_hash = ?, must_change_pw = 'Y', updated_at = ? WHERE user_id = ? AND status <> 'LEFT' AND role = ?
      AND EXISTS (SELECT 1 FROM users m WHERE m.user_id = ? AND m.role = ? AND m.status = 'ACTIVE')`)
      .bind(await hashPassword(t.email.slice(0, 100)), now(), id, t.role, me.user_id, me.role), // 로그인도 비밀번호를 100자까지만 읽는다
    abortIfNone(db),
    audit(db, me.user_id, '비밀번호리셋', 'users', id),
    db.prepare('DELETE FROM user_sessions WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM device_tokens WHERE user_id = ?').bind(id),
    clearTries(db, t.email, id), // 비밀번호를 여러 번 틀려 잠긴 사람도 바로 로그인
  ])
  return c.json({ ok: true })
})

/**
 * 탈퇴 회원 보관 정보(최종관리자만). 목록에는 개인정보를 넣지 않고, 한 명씩 열어 볼 때마다 이력에 남긴다.
 * 이름이나 연락처로 찾으면 맞는 회원이 있는지 드러나므로 검색도 남긴다. 검색어는 개인정보일 수 있어 적지 않는다
 */
admin.get('/withdrawn', owner, async (c) => {
  const q = (c.req.query('q') ?? '').trim()
  if (q) await viewLog(c, '탈퇴회원검색', '-')
  return paged(c, `SELECT w.user_id, w.left_at, w.delete_at, u.role, (SELECT count(*) FROM orders o WHERE o.user_id = w.user_id) AS orders
    FROM withdrawn_users w JOIN users u ON u.user_id = w.user_id
    WHERE w.name LIKE ?1 ESCAPE '\\' OR w.email LIKE ?1 ESCAPE '\\' OR w.phone LIKE ?2 ESCAPE '\\' OR CAST(w.user_id AS TEXT) = ?3
      OR EXISTS (SELECT 1 FROM json_each(w.depositors) j WHERE j.key = ?3 OR j.value LIKE ?1 ESCAPE '\\')
    ORDER BY w.left_at DESC, w.user_id DESC`, like(c), likeTel(c), q)
})
admin.get('/withdrawn/:id', owner, async (c) => {
  const w = await one<Record<string, string>>(c.env.DB, 'SELECT * FROM withdrawn_users WHERE user_id = ?', idParam(c))
  if (!w) throw new ApiError(404, '보관 중인 정보가 없습니다.')
  await viewLog(c, '탈퇴회원조회', w.user_id)
  return c.json({ ...w, depositors: Object.entries(JSON.parse(w.depositors)).map(([order_id, name]) => ({ order_id, name })) })
})
const viewLog = (c: Ctx, action: string, id: string) => c.env.DB.prepare(`INSERT INTO audit_logs (user_id, action, target_table, target_id, created_at) VALUES (?, ?, 'withdrawn_users', ?, ?)`)
  .bind(uid(c), action, String(id), now()).run()

// ── 공지·팝업 ────────────────────────────────────────
admin.get('/notices', async (c) => paged(c, `SELECT n.*, u.name AS writer FROM notices n JOIN users u ON u.user_id = n.created_by ORDER BY n.notice_id DESC`))
admin.post('/notices', async (c) => saveNotice(c, null))
admin.put('/notices/:id', async (c) => saveNotice(c, idParam(c)))
async function saveNotice(c: Ctx, id: number | null) {
  const b = await readBody(c), db = c.env.DB
  const v = [text(b, 'title', '제목', 100), text(b, 'content', '내용', 5000), yn(b, 'pin_yn', 'N'), yn(b, 'use_yn')]
  await runChecked(c, [
    id ? db.prepare('UPDATE notices SET title = ?, content = ?, pin_yn = ?, use_yn = ? WHERE notice_id = ?').bind(...v, id)
      : db.prepare('INSERT INTO notices (title, content, pin_yn, use_yn, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(...v, uid(c), now()),
    audit(db, uid(c), id ? '공지수정' : '공지등록', 'notices', id ?? String(v[0])),
  ])
  return c.json({ ok: true })
}

admin.get('/popups', async (c) => c.json({ list: await all(c.env.DB, 'SELECT * FROM popups ORDER BY use_yn DESC, sort_no, popup_id DESC') }))
admin.post('/popups', async (c) => savePopup(c, null))
admin.put('/popups/:id', async (c) => savePopup(c, idParam(c)))
async function savePopup(c: Ctx, id: number | null) {
  const b = await readBody(c), db = c.env.DB
  const link = optText(b, 'link_url', '링크', 500)
  // javascript: 같은 주소와 //다른사이트 형태를 막는다
  if (link && !/^https:\/\/[^\s]+$/.test(link) && !/^\/(?![/\\])[^\s]*$/.test(link)) throw new ApiError(400, '링크는 https:// 또는 /로 시작해야 합니다.')
  const start = dateTime(b, 'start_at', '시작'), end = b.end_at ? dateTime(b, 'end_at', '종료') : null
  if (end && end <= start) throw new ApiError(400, '종료 일시는 시작보다 뒤여야 합니다.')
  const v = [text(b, 'title', '제목', 100), optText(b, 'content', '내용', 1000), imagePath(b, 'popup'), link, start, end, int(b, 'sort_no', '정렬순서', 0, 9999), yn(b, 'use_yn')]
  await runChecked(c, [
    id ? db.prepare('UPDATE popups SET title = ?, content = ?, image_path = ?, link_url = ?, start_at = ?, end_at = ?, sort_no = ?, use_yn = ? WHERE popup_id = ?').bind(...v, id)
      : db.prepare('INSERT INTO popups (title, content, image_path, link_url, start_at, end_at, sort_no, use_yn, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(...v, now()),
    audit(db, uid(c), id ? '팝업수정' : '팝업등록', 'popups', id ?? String(v[0])),
  ])
  return c.json({ ok: true })
}

/** 사진 올리기. 화면에서 WebP로 줄여 보내고, 서버는 파일 앞부분(매직 넘버)으로 형식을 확인한다 */
admin.post('/files/:kind', async (c) => {
  const kind = c.req.param('kind')
  if (kind !== 'space' && kind !== 'popup') throw new ApiError(404, '없는 주소입니다.')
  if (kind === 'space' && c.get('user').role !== 'ADMIN') throw new ApiError(403, '공간 사진은 최종관리자만 올릴 수 있습니다.')
  const buf = new Uint8Array(await c.req.arrayBuffer())
  if (buf.length > 5 * 1024 * 1024) throw new ApiError(413, '사진은 5MB까지 올릴 수 있습니다.')
  const ascii = (a: number, z: number) => String.fromCharCode(...buf.slice(a, z))
  const ext = ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP' ? 'webp'
    : buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? 'jpg'
    : buf[0] === 0x89 && ascii(1, 4) === 'PNG' ? 'png' : null
  if (!ext) throw new ApiError(400, '사진 파일(JPG, PNG, WebP)만 올릴 수 있습니다.')
  const path = `${kind}/${crypto.randomUUID()}.${ext}`
  await c.env.FILES.put(path, buf, { httpMetadata: { contentType: ext === 'jpg' ? 'image/jpeg' : `image/${ext}` } })
  return c.json({ path }, 201)
})

// ── 할인 ─────────────────────────────────────────────
admin.get('/promotions', owner, async (c) => c.json({ today: today(), list: await all(c.env.DB, 'SELECT * FROM promotions ORDER BY promo_id DESC') }))
admin.post('/promotions', owner, async (c) => savePromo(c, null))
admin.put('/promotions/:id', owner, async (c) => savePromo(c, idParam(c)))
async function savePromo(c: Ctx, id: number | null) {
  const b = await readBody(c), db = c.env.DB
  const start = date(b, 'start_date', '시작'), end = b.end_date ? date(b, 'end_date', '종료') : null, use = yn(b, 'use_yn')
  if (end && end < start) throw new ApiError(400, '종료일은 시작일보다 빠를 수 없습니다.')
  if (use === 'Y') {
    const dup = await one<{ name: string }>(db, `SELECT name FROM promotions WHERE use_yn = 'Y' AND promo_id <> ?1
      AND start_date <= COALESCE(?3, '9999-12-31') AND COALESCE(end_date, '9999-12-31') >= ?2 LIMIT 1`, id ?? 0, start, end)
    if (dup) throw new ApiError(409, `기간이 겹치는 할인이 있습니다: ${dup.name}`)
  }
  const v = [text(b, 'name', '할인명', 50), int(b, 'discount_rate', '할인율', 1, 99), start, end, use]
  await runChecked(c, [
    id ? db.prepare('UPDATE promotions SET name = ?, discount_rate = ?, start_date = ?, end_date = ?, use_yn = ? WHERE promo_id = ?').bind(...v, id)
      : db.prepare('INSERT INTO promotions (name, discount_rate, start_date, end_date, use_yn, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(...v, now()),
    audit(db, uid(c), id ? '할인수정' : '할인등록', 'promotions', id ?? String(v[0]), `${v[1]}%, ${start} ~ ${end ?? '미정'}, 사용 ${use}`),
  ])
  return c.json({ ok: true })
}

// ── 문의 ─────────────────────────────────────────────
admin.get('/inquiries', async (c) => {
  const status = filters({ NEW: `i.status = 'NEW'`, DONE: `i.status = 'DONE'` })(c.req.query('status'))
  const kind = filters({ BOOKING: `i.kind = 'BOOKING'`, FRANCHISE: `i.kind = 'FRANCHISE'`, ETC: `i.kind = 'ETC'` })(c.req.query('kind'))
  return paged(c, `SELECT i.*, u.name AS handler FROM inquiries i LEFT JOIN users u ON u.user_id = i.handled_by WHERE ${status} AND ${kind}
    AND (i.name LIKE ?1 ESCAPE '\\' OR i.phone LIKE ?2 ESCAPE '\\' OR i.email LIKE ?1 ESCAPE '\\' OR i.region LIKE ?1 ESCAPE '\\' OR i.title LIKE ?1 ESCAPE '\\')
    ORDER BY i.inquiry_id DESC`, like(c), likeTel(c))
})
/** 처리 상태와 메모. 화면이 읽은 상태와 처리일시(old_*)가 지금과 다르면 다른 직원이 먼저 저장한 것이라 거부한다. 이력에는 문의한 사람의 정보를 남기지 않는다 */
admin.put('/inquiries/:id', async (c) => {
  const id = idParam(c), b = await readBody(c), db = c.env.DB
  const status = pick(b, 'status', '상태', ['NEW', 'DONE'] as const), memo = optText(b, 'memo', '메모', 1000)
  const oldStatus = pick(b, 'old_status', '이전 상태', ['NEW', 'DONE'] as const), oldAt = b.old_handled_at === null ? null : dateTime(b, 'old_handled_at', '이전 처리')
  if (!(await one(db, 'SELECT 1 FROM inquiries WHERE inquiry_id = ?', id))) throw new ApiError(404, '문의를 찾을 수 없습니다.')
  const KO: Record<string, string> = { NEW: '접수', DONE: '완료' }
  await runChecked(c, [
    db.prepare('UPDATE inquiries SET status = ?, memo = ?, handled_by = ?, handled_at = ? WHERE inquiry_id = ? AND status = ? AND handled_at IS ?').bind(status, memo, uid(c), now(), id, oldStatus, oldAt),
    audit(db, uid(c), '문의처리', 'inquiries', id, oldStatus === status ? '메모 수정' : `${KO[oldStatus]} → ${KO[status]}`),
  ], '다른 직원이 먼저 저장했습니다. 창을 닫고 다시 열어 확인해 주세요.')
  return c.json({ ok: true })
})

// ── 운영 설정·이력 ───────────────────────────────────
const numIn = (min: number, max: number) => (v: string) => /^\d+$/.test(v) && +v >= min && +v <= max
const SETTING_RULES: Record<string, (v: string) => boolean> = {
  DEPOSIT_DUE_HOURS: numIn(1, 72), REFUND_LIMIT_HOURS: numIn(0, 720), PASS_REMIND_DAYS: numIn(1, 60), START_REMIND_MIN: numIn(5, 1440),
  OPEN_TIME: (v) => /^([01]\d|2[0-3]):00$/.test(v), CLOSE_TIME: (v) => /^(0[1-9]|1\d|2[0-4]):00$/.test(v),
  BANK_PUSH_MODE: (v) => ['OFF', 'CAPTURE', 'SHADOW', 'LIVE'].includes(v), BANK_PUSH_ALERT_MIN: numIn(10, 720), BANK_PUSH_HOLD_CANCEL: (v) => v === 'Y' || v === 'N',
  BANK_NAME: (v) => v.length <= 30, BANK_ACCOUNT: (v) => /^[\d-]{0,30}$/.test(v), BANK_HOLDER: (v) => v.length <= 30,
  CONTACT_TEL: (v) => v === '' || (/^\d+(-\d+)*$/.test(v) && v.length >= 8 && v.length <= 20),
  NAVER_MAP_ID: (v) => /^[A-Za-z0-9]{0,50}$/.test(v), // 화면이 스크립트 주소에 붙이므로 영문·숫자만
}
admin.get('/settings', owner, async (c) => c.json({ list: await all(c.env.DB, 'SELECT setting_key, setting_value, description, updated_at FROM settings') }))
admin.put('/settings', owner, async (c) => {
  const b = await readBody(c), db = c.env.DB, old = await getSettings(db)
  const changed = Object.entries(b).filter(([k, v]) => Object.hasOwn(SETTING_RULES, k) && old[k] !== v) as [string, string][]
  for (const [k, v] of changed) if (typeof v !== 'string' || !SETTING_RULES[k](v)) throw new ApiError(400, `설정값을 확인해 주세요. (${k})`)
  const next = { ...old, ...Object.fromEntries(changed) }
  if (next.CLOSE_TIME <= next.OPEN_TIME) throw new ApiError(400, '운영 종료는 시작보다 늦어야 합니다.')
  if (changed.length) {
    await runChecked(c, changed.flatMap(([k, v]) => [
      db.prepare('UPDATE settings SET setting_value = ?, updated_by = ?, updated_at = ? WHERE setting_key = ?').bind(v, uid(c), now(), k),
      audit(db, uid(c), '설정변경', 'settings', k, `${old[k]} → ${v}`),
    ]))
  }
  return c.json({ ok: true })
})

admin.get('/audit', owner, async (c) => paged(c, `SELECT l.*, u.name AS user_name FROM audit_logs l LEFT JOIN users u ON u.user_id = l.user_id
  WHERE (l.action LIKE ?1 ESCAPE '\\' OR u.name LIKE ?1 ESCAPE '\\' OR ?1 = '%%') ORDER BY l.log_id DESC`, like(c)))
