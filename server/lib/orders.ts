import { ApiError, type Ctx, type Env } from '../env.ts'
import { deviceAlerts, holdCancel } from './bankdevice.ts'
import { waitingForStaff } from './depositwait.ts'
import { activePromo, all, audit, getSettings, isUnique, notiStaff, notiUser, one, priceOf, run, runChecked, waiter } from './db.ts'
import { addDays, addMinutes, dateRange, hourAt, now, passEndDate, toMs, today } from './time.ts'

/** 예약 가능한 최대 기간과 고객 1명이 동시에 가질 수 있는 미확정 신청 수 (자리 독점 방지) */
export const MAX_AHEAD_DAYS = 90
export const MAX_UNPAID = 5

export interface Space {
  space_id: number; branch_id: number; space_type: 'ROOM' | 'SEAT'; name: string; capacity: number
  hourly_price: number | null; day_price: number | null; grade_id: number | null
  image_path: string | null; description: string | null; sort_no: number; use_yn: string
}

export interface OrderRow {
  order_id: number; user_id: number; order_type: 'BOOKING' | 'PASS'; amount: number; status: string
  confirmed_at: string | null; confirm_method: 'STAFF' | 'AUTO'; unit: 'DAY' | 'MONTH' | null; res_status: string; start_at: string; end_at: string; space_name: string
  depositor_name: string; user_name: string; created_at: string
}

export type HourState = 'FREE' | 'BOOKED' | 'CLOSED' | 'PAST'

export const openHours = (s: Record<string, string>) => ({
  open: parseInt(s.OPEN_TIME ?? '0', 10), close: parseInt(s.CLOSE_TIME ?? '24', 10),
})

export const findSpace = (db: D1Database, id: number, type: 'ROOM' | 'SEAT') => one<Space>(db,
  `SELECT s.* FROM spaces s JOIN branches b ON b.branch_id = s.branch_id
    WHERE s.space_id = ? AND s.space_type = ? AND s.use_yn = 'Y' AND b.use_yn = 'Y'`, id, type)

/** 하루 24칸의 상태. 화면 표시와 예약 검사가 같은 함수를 쓴다 */
export async function dayHours(db: D1Database, spaceId: number, date: string): Promise<HourState[]> {
  const from = hourAt(date, 0), to = hourAt(date, 24)
  const [locks, closures, settings] = await Promise.all([
    all<{ slot_start: string }>(db, 'SELECT slot_start FROM slot_locks WHERE space_id = ? AND slot_start >= ? AND slot_start < ?', spaceId, from, to),
    all<{ start_at: string; end_at: string }>(db, 'SELECT start_at, end_at FROM space_closures WHERE space_id = ? AND start_at < ? AND end_at > ?', spaceId, to, from),
    getSettings(db),
  ])
  const booked = new Set(locks.map((l) => l.slot_start))
  const { open, close } = openHours(settings)
  const cur = now()
  return Array.from({ length: 24 }, (_, h) => {
    const s = hourAt(date, h), e = hourAt(date, h + 1)
    if (s <= cur) return 'PAST'
    if (h < open || h >= close || closures.some((c) => c.start_at < e && c.end_at > s)) return 'CLOSED'
    return booked.has(s) ? 'BOOKED' : 'FREE'
  })
}

/** 시작이 코앞인 신청도 입금할 시간이 있도록 남기는 최소 시간(분) */
const MIN_PAY_MIN = 30
/** at에 신청한 하루 단위 예약이 시작되는 시각. 운영 시작과 '30분 뒤부터 가장 가까운 정시' 중 늦은 쪽이고, 24 이상이면 그날은 시작할 수 없다 */
const firstHour = (date: string, open: number, at = now()) => Math.max(open, Math.ceil((toMs(addMinutes(at, MIN_PAY_MIN)) - toMs(date)) / 3600_000))
const changedStart = (hour: number) => new ApiError(409, `이용 시작 시각이 ${String(hour).padStart(2, '0')}:00으로 바뀌었습니다. 확인하고 다시 신청해 주세요.`)

/** 고객이 시간제로 예약할 수 있는지. 직원의 대리 예약은 항상 가능 */
export const hourlyOpen = (env: Env) => env.HOURLY_BOOKING === 'Y'

/**
 * 1일권을 팔 수 있는 시작 시각인지. 운영 종료까지 시간제로 쓰는 값이 1일권보다 싸면 숨긴다.
 * 1시간 3,000원·1일권 30,000원, 24시 종료면 15시부터 숨겨진다.
 * 시간제를 고를 수 없는 고객에게는 오늘만 숨긴다. 다른 날도 비교하면 운영시간이 짧을 때 예약할 방법이 없어진다.
 */
export const dayPassOk = (s: Pick<Space, 'hourly_price' | 'day_price'>, date: string, startHour: number, close: number, hourly: boolean) =>
  s.day_price !== null && startHour < close && ((!hourly && date > today()) || (s.hourly_price ?? 0) * (close - startHour) >= s.day_price)

/** 날짜만 고른 1일권의 시작 시각(firstHour). 그때부터 운영 종료까지 모두 비어 있지 않으면 null */
export function dayStart(s: Space, date: string, states: HourState[], settings: Record<string, string>, hourly: boolean): number | null {
  const { open, close } = openHours(settings), h = firstHour(date, open)
  return dayPassOk(s, date, h, close, hourly) && states.slice(h, close).every((x) => x === 'FREE') ? h : null
}

async function beforeOrder(env: Env, wait: (p: Promise<unknown>) => void) {
  await expireOrders(env, wait)
  const settings = await getSettings(env.DB)
  if (!settings.BANK_ACCOUNT) throw new ApiError(409, '입금 계좌가 아직 등록되지 않아 신청할 수 없습니다.')
  return settings
}

/**
 * 신청 저장의 첫 문장. 고객의 미확정 신청이 한도면 0건이 들어가고, 뒤 문장도 changes() 조건으로 0건이 된다.
 * "입금했어요" 뒤 취소해 입금 여부를 아직 모르는 환불대기도 센다 (신청·취소 반복으로 직원 알림을 계속 보내는 것 방지).
 * 건수 확인을 저장과 같은 트랜잭션에서 해야 동시 요청으로 한도를 넘지 못한다. 신청하는 사이 탈퇴한 회원의 주문이 생기지 않게 상태도 함께 본다.
 */
function insertOrder(db: D1Database, userId: number, type: string, p: ReturnType<typeof priceOf>, promoId: number | null, depositor: string, due: string, at: string, isStaff: boolean) {
  return db.prepare(`INSERT INTO orders (user_id, order_type, list_amount, discount_amount, promo_id, amount, depositor_name, due_at, created_at)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
     WHERE EXISTS (SELECT 1 FROM users WHERE user_id = ?1 AND status = 'ACTIVE')
       AND (?10 OR (SELECT count(*) FROM orders WHERE user_id = ?1
       AND (status IN ('PENDING','CLAIMED') OR (status = 'REFUND_WAIT' AND confirmed_at IS NULL))) < ?11)`)
    .bind(userId, type, p.list, p.discount, promoId, p.amount, depositor, due, at, isStaff ? 1 : 0, MAX_UNPAID)
}

/** 저장된 주문 번호. 한도에 걸려 저장되지 않았으면 오류 (직원의 대리 예약에는 한도가 없다) */
function savedOrderId(res: D1Result[], isStaff: boolean): number {
  if (!res[0].meta.changes) throw new ApiError(409, isStaff ? '이용 중인 고객이 아닙니다.' : `입금 확인 전인 신청은 ${MAX_UNPAID}건까지 가능합니다.`)
  return res[0].meta.last_row_id
}

export interface BookingInput { spaceId: number; date: string; startHour: number; hours: number; priceType: 'HOUR' | 'DAY'; depositor: string }

export async function createBooking(c: Ctx, userId: number, isStaff: boolean, b: BookingInput): Promise<number> {
  const db = c.env.DB, hourly = isStaff || hourlyOpen(c.env)
  if (b.priceType === 'HOUR' && !hourly) throw new ApiError(400, '회의실은 하루 단위로만 예약할 수 있습니다.')
  const settings = await beforeOrder(c.env, waiter(c))
  const day = today()
  if (b.date < day || b.date > addDays(day, MAX_AHEAD_DAYS)) throw new ApiError(400, `예약은 오늘부터 ${MAX_AHEAD_DAYS}일 안의 날짜만 가능합니다.`)
  const space = await findSpace(db, b.spaceId, 'ROOM')
  if (!space) throw new ApiError(404, '예약할 수 없는 회의실입니다.')
  if (b.priceType === 'DAY') {
    if (space.day_price === null) throw new ApiError(400, '1일권을 판매하지 않는 회의실입니다.')
    // 고객은 시작 시각을 고르지 않는다. 화면을 연 뒤 시간이 지나 시작이 늦춰졌으면 새 시각을 보고 다시 신청하게 한다
    const { open, close } = openHours(settings), start = hourly ? b.startHour : Math.max(b.startHour, firstHour(b.date, open))
    if (!dayPassOk(space, b.date, start, close, hourly)) {
      throw new ApiError(400, hourly ? '이 시각부터는 시간제가 더 저렴합니다. 시간제로 예약해 주세요.'
        : b.date === day ? '오늘 1일권 신청이 끝났습니다. 다른 날짜를 선택해 주세요.' : '이 시각에는 1일권을 시작할 수 없습니다.')
    }
    if (start !== b.startHour) throw changedStart(start)
  }

  const endHour = b.priceType === 'DAY' ? 24 : b.startHour + b.hours
  if (endHour > 24) throw new ApiError(400, '자정을 넘는 예약은 날짜를 나눠서 신청해 주세요.')
  const states = (await dayHours(db, space.space_id, b.date)).slice(b.startHour, endHour)
  // 1일권은 자정까지 잠그므로 운영 종료 뒤의 칸(CLOSED)도 섞일 수 있다. 시작 칸만 이용 가능하면 되고, 휴무는 아래에서 따로 막는다
  if (states.includes('PAST')) throw new ApiError(400, '이미 지난 시간은 예약할 수 없습니다.')
  if (states.includes('BOOKED')) throw new ApiError(409, '방금 다른 예약이 들어왔습니다. 다른 시간을 선택해 주세요.')
  const { close } = openHours(settings)
  if (states.some((s, i) => s === 'CLOSED' && !(b.priceType === 'DAY' && i > 0 && b.startHour + i >= close))) {
    throw new ApiError(409, '운영시간이 아니거나 휴무·점검 중인 시간입니다.')
  }

  const at = now()
  const start = hourAt(b.date, b.startHour), end = hourAt(b.date, endHour)
  const slots = Array.from({ length: endHour - b.startHour }, (_, i) => hourAt(b.date, b.startHour + i))
  const promo = await activePromo(db, day)
  const price = priceOf(b.priceType === 'DAY' ? space.day_price! : space.hourly_price! * b.hours, promo)
  const limit = addMinutes(at, Number(settings.DEPOSIT_DUE_HOURS) * 60)
  const due = limit < start ? limit : start // 이용 시작이 더 빠르면 시작 시각까지

  try {
    const res = await db.batch([
      insertOrder(db, userId, 'BOOKING', price, promo?.promo_id ?? null, b.depositor, due, at, isStaff),
      db.prepare(`INSERT INTO bookings (order_id, user_id, space_id, price_type, start_at, end_at, created_at)
        SELECT last_insert_rowid(), ?, ?, ?, ?, ?, ? WHERE changes() > 0`).bind(userId, space.space_id, b.priceType, start, end, at),
      db.prepare(`INSERT INTO slot_locks (space_id, slot_start, booking_id)
        SELECT ?, value, last_insert_rowid() FROM json_each(?) WHERE changes() > 0`).bind(space.space_id, JSON.stringify(slots)),
    ])
    return savedOrderId(res, isStaff)
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, '방금 다른 예약이 들어왔습니다. 다른 시간을 선택해 주세요.')
    throw e
  }
}

/** at에 신청한 하루 이용권의 시작 시각(firstHour). 그날 운영이 끝나면 null */
export function seatDayStart(date: string, settings: Record<string, string>, at = now()): number | null {
  const { open, close } = openHours(settings), h = firstHour(date, open, at)
  return h < close ? h : null
}
/** 이미 신청한 하루 이용권의 시작 일시. 이용권에는 날짜만 저장하므로 신청한 때로 다시 계산한다 */
const seatStart = (date: string, createdAt: string, settings: Record<string, string>) => hourAt(date, seatDayStart(date, settings, createdAt) ?? openHours(settings).open)

/** startHour: 하루 이용권을 신청할 때 화면에 보인 시작 시각. 있으면 지금 시작 시각과 같은지 확인한다 */
export interface PassInput { spaceId: number; productId: number; startDate: string; startHour?: number; depositor: string }

export async function createPass(c: Ctx, userId: number, isStaff: boolean, b: PassInput): Promise<number> {
  const db = c.env.DB
  const settings = await beforeOrder(c.env, waiter(c))
  const day = today()
  if (b.startDate < day || b.startDate > addDays(day, MAX_AHEAD_DAYS)) throw new ApiError(400, `시작일은 오늘부터 ${MAX_AHEAD_DAYS}일 안에서 선택해 주세요.`)
  const space = await findSpace(db, b.spaceId, 'SEAT')
  // 좌석 등급과 상품 등급이 다르면 결과가 없다
  const product = space && await one<{ price: number; months: number; unit: 'DAY' | 'MONTH' }>(db,
    `SELECT price, months, unit FROM pass_products WHERE product_id = ? AND grade_id = ? AND use_yn = 'Y'`, b.productId, space.grade_id)
  if (!space || !product) throw new ApiError(404, '신청할 수 없는 좌석 또는 이용권입니다.')

  const oneDay = product.unit === 'DAY', hour = oneDay ? seatDayStart(b.startDate, settings) : null
  if (oneDay && hour === null) throw new ApiError(400, '오늘 하루 이용권 신청이 끝났습니다. 다른 날짜를 선택해 주세요.')
  if (hour !== null && b.startHour !== undefined && b.startHour !== hour) throw changedStart(hour)
  const end = oneDay ? b.startDate : passEndDate(b.startDate, product.months)
  const closed = await one<{ start_at: string }>(db, 'SELECT start_at FROM space_closures WHERE space_id = ? AND start_at < ? AND end_at > ? ORDER BY start_at',
    space.space_id, hourAt(end, 24), hourAt(b.startDate, 0))
  if (closed) throw new ApiError(409, `이용 기간에 휴무·점검(${closed.start_at.slice(0, 10)})이 있어 신청할 수 없습니다.`)

  const at = now()
  const promo = await activePromo(db, day)
  const limit = addMinutes(at, Number(settings.DEPOSIT_DUE_HOURS) * 60), start = hour === null ? limit : hourAt(b.startDate, hour)
  const due = limit < start ? limit : start // 하루 이용권은 회의실처럼 이용 시작이 더 빠르면 시작 시각까지
  try {
    const res = await db.batch([
      insertOrder(db, userId, 'PASS', priceOf(product.price, promo), promo?.promo_id ?? null, b.depositor, due, at, isStaff),
      db.prepare(`INSERT INTO passes (order_id, user_id, product_id, space_id, start_date, end_date, created_at)
        SELECT last_insert_rowid(), ?, ?, ?, ?, ?, ? WHERE changes() > 0`).bind(userId, b.productId, space.space_id, b.startDate, end, at),
      db.prepare(`INSERT INTO pass_locks (space_id, use_date, pass_id)
        SELECT ?, value, last_insert_rowid() FROM json_each(?) WHERE changes() > 0`).bind(space.space_id, JSON.stringify(dateRange(b.startDate, end))),
    ])
    return savedOrderId(res, isStaff)
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, oneDay ? '선택한 날에 이미 이용 중인 좌석입니다.' : '선택한 기간에 이미 이용 중인 좌석입니다.')
    throw e
  }
}

/** 예약과 이용권을 한 모양으로 조회하는 공통 SQL */
export const ORDER_SQL = `
  SELECT o.order_id, o.user_id, o.order_type, o.list_amount, o.discount_amount, o.amount, o.depositor_name, o.status,
         o.due_at, o.claimed_at, o.confirmed_at, o.confirm_method, o.created_at, u.name AS user_name, u.phone AS user_phone,
         s.space_id, s.name AS space_name, s.image_path, b.price_type, pp.name AS product_name, pp.unit,
         COALESCE(b.status, p.status) AS res_status,
         COALESCE(b.start_at, p.start_date) AS start_at, COALESCE(b.end_at, p.end_date) AS end_at,
         COALESCE(b.cancelled_at, p.cancelled_at) AS cancelled_at, COALESCE(b.cancel_reason, p.cancel_reason) AS cancel_reason,
         r.refund_id, r.amount AS refund_amount, r.status AS refund_status, r.processed_at AS refunded_at,
         (r.account_enc IS NOT NULL) AS has_account
    FROM orders o
    JOIN users u ON u.user_id = o.user_id
    LEFT JOIN bookings b ON b.order_id = o.order_id
    LEFT JOIN passes p ON p.order_id = o.order_id
    LEFT JOIN pass_products pp ON pp.product_id = p.product_id
    JOIN spaces s ON s.space_id = COALESCE(b.space_id, p.space_id)
    LEFT JOIN refunds r ON r.order_id = o.order_id`

export const findOrder = (db: D1Database, id: number) => one<OrderRow>(db, `${ORDER_SQL} WHERE o.order_id = ?`, id)

export const describe = (o: OrderRow) =>
  o.order_type === 'BOOKING' ? `${o.space_name} ${o.start_at.slice(0, 16)}` : `${o.space_name} ${o.unit === 'DAY' ? `${o.start_at} 하루` : `${o.start_at} ~ ${o.end_at}`}`

/** 하루 단위로 쓰는 예약: 회의실과 하루 이용권. 이용 시작 전 환불 기준을 같이 쓴다 */
export const isShort = (o: OrderRow) => o.order_type === 'BOOKING' || o.unit === 'DAY'
/** 이용 시작 일시 */
export const useStart = (o: OrderRow, settings: Record<string, string>) => (o.order_type === 'BOOKING' ? o.start_at : seatStart(o.start_at, o.created_at, settings))

/**
 * 입금 확인 → 예약 확정. 직원 확인과 공기계 자동 확정이 같이 쓴다.
 * by가 null이면 자동 확정. after가 true면 바로 앞 문장(입금 내역 연결)이 0건일 때 같이 0건이 된다.
 */
export function confirmStmts(db: D1Database, o: OrderRow, by: number | null, after = false) {
  const [table, to] = o.order_type === 'BOOKING' ? ['bookings', 'CONFIRMED'] : ['passes', 'ACTIVE']
  // 고객이 환불 없이 취소한 건은 입금 사실만 기록하고 취소 상태는 그대로 둔다
  const cancelled = o.res_status === 'CANCELLED'
  return [
    // 조회한 뒤 고객이 취소했으면 0건이 되도록 예약 상태도 함께 확인
    db.prepare(`UPDATE orders SET status = 'PAID', confirmed_by = ?, confirmed_at = ?, confirm_method = ? WHERE order_id = ? AND status IN ('PENDING','CLAIMED')
      AND EXISTS (SELECT 1 FROM ${table} r WHERE r.order_id = orders.order_id AND r.status = ?)${after ? ' AND changes() > 0' : ''}`)
      .bind(by, now(), by === null ? 'AUTO' : 'STAFF', o.order_id, o.res_status),
    ...(cancelled ? [] : [db.prepare(`UPDATE ${table} SET status = '${to}' WHERE order_id = ? AND status = 'HOLD' AND changes() > 0`).bind(o.order_id)]),
    audit(db, by, by === null ? '자동입금확인' : '입금확인', 'orders', o.order_id, `${o.status} → PAID, ${o.amount}원${cancelled ? ', 취소된 예약' : ''}`),
    ...(cancelled ? [] : [notiUser(db, o.user_id, 'CONFIRMED', '입금이 확인되었습니다', `${describe(o)} 이용이 확정되었습니다.`)]),
  ]
}

/** 취소된 주문을 환불 대기로. 입금 내역에 연결하면서 부르면(after) 입금 확인자도 기록한다 */
export function refundStmts(db: D1Database, o: OrderRow, amount: number, by: number, after = false) {
  const at = now()
  return [
    after
      ? db.prepare(`UPDATE orders SET status = 'REFUND_WAIT', confirmed_by = COALESCE(confirmed_by, ?), confirmed_at = COALESCE(confirmed_at, ?)
          WHERE order_id = ? AND status = ? AND changes() > 0`).bind(by, at, o.order_id, o.status)
      : db.prepare(`UPDATE orders SET status = 'REFUND_WAIT' WHERE order_id = ? AND status = ?`).bind(o.order_id, o.status),
    db.prepare('INSERT INTO refunds (order_id, amount, created_at) SELECT ?, ?, ? WHERE changes() > 0').bind(o.order_id, amount, at),
    audit(db, by, '환불등록', 'orders', o.order_id, `${o.status} → REFUND_WAIT, ${amount}원`),
    notiUser(db, o.user_id, 'CANCELLED', '환불계좌를 입력해 주세요', `${describe(o)} 환불을 위해 계좌를 입력해 주세요.`),
  ]
}

/** 이용 시작까지 환불 기준시간 이상 남았는지 */
export const refundable = (startAt: string, limitHours: number) => toMs(startAt) - toMs(now()) >= limitHours * 3600_000

export interface CancelOption {
  by: 'CUSTOMER' | 'ADMIN'
  actorId: number
  /** 0이면 환불 없음 */
  refundAmount: number
  account?: { bank: string; enc: string; holder: string } | null
}

/** 예약·이용권 취소. 조회한 상태(o.status) 그대로일 때만 처리된다 */
export async function cancelOrder(c: Ctx, o: OrderRow, opt: CancelOption) {
  const db = c.env.DB
  const at = now()
  const [table, lock, pk] = o.order_type === 'BOOKING' ? ['bookings', 'slot_locks', 'booking_id'] : ['passes', 'pass_locks', 'pass_id']
  // 입금 완료 후 환불 없이 취소하면 주문은 PAID로 남아 매출에 포함된다
  // 고객이 "입금했어요" 뒤 환불 없이 취소하면 CLAIMED로 남겨 직원이 입금 여부를 기록하게 한다
  const unchecked = opt.by === 'CUSTOMER' && o.status === 'CLAIMED' && o.amount > 0 && opt.refundAmount === 0
  const next = opt.refundAmount > 0 ? 'REFUND_WAIT' : o.status === 'PAID' || unchecked ? o.status : 'CANCELLED'
  const what = describe(o)
  const stmts = [
    db.prepare(`UPDATE ${table} SET status = 'CANCELLED', cancelled_at = ?, cancel_reason = ?
      WHERE order_id = ? AND status <> 'CANCELLED' AND (SELECT status FROM orders WHERE order_id = ?) = ?`)
      .bind(at, opt.by, o.order_id, o.order_id, o.status),
    db.prepare('UPDATE orders SET status = ? WHERE order_id = ? AND changes() > 0').bind(next, o.order_id),
    audit(db, opt.actorId, opt.by === 'ADMIN' ? '관리자취소' : '고객취소', 'orders', o.order_id, `${o.status} → ${next}, 환불 ${opt.refundAmount}원`),
  ]
  if (opt.refundAmount > 0) {
    stmts.push(db.prepare(`INSERT INTO refunds (order_id, amount, bank_name, account_enc, holder_name, created_at)
      SELECT ?, ?, ?, ?, ?, ? WHERE changes() > 0`)
      .bind(o.order_id, opt.refundAmount, opt.account?.bank ?? null, opt.account?.enc ?? null, opt.account?.holder ?? null, at))
  }
  if (opt.by === 'ADMIN') {
    const tail = opt.refundAmount > 0 ? ' 환불계좌를 입력해 주세요.' : ''
    stmts.push(notiUser(db, o.user_id, 'CANCELLED', '예약이 취소되었습니다', `${what} 이용이 취소되었습니다.${tail}`))
  } else if (opt.refundAmount > 0) {
    stmts.push(notiStaff(db, 'CANCELLED', '환불 요청', `${what} 취소로 ${opt.refundAmount.toLocaleString('ko-KR')}원 환불이 필요합니다.`))
  } else if (unchecked) {
    stmts.push(notiStaff(db, 'CANCELLED', '환불 없는 취소', `${what} 이용이 환불 없이 취소되었습니다. 입금 여부를 확인해 주세요.`))
  }
  stmts.push(db.prepare(`DELETE FROM ${lock} WHERE ${pk} IN (SELECT ${pk} FROM ${table} WHERE order_id = ? AND status = 'CANCELLED')`).bind(o.order_id))
  await runChecked(c, stmts)
}

/** 입금기한이 지난 PENDING 주문 자동취소. CLAIMED("입금했어요")는 대상이 아님 */
export async function expireOrders(env: Env, wait: (p: Promise<unknown>) => void) {
  const db = env.DB
  const at = now()
  if (!(await one(db, `SELECT 1 FROM orders WHERE status = 'PENDING' AND due_at <= ? LIMIT 1`, at))) return
  // 공기계가 끊겨 입금 알림을 못 받는 동안과, 직원 확인을 기다리는 입금이 있는 주문은 이용이 시작된 것만 취소한다.
  // 월 이용권은 당일 신청이 많아 시작일 다음 날부터 시작된 것으로 본다
  const keep = (await holdCancel(db, at)) ? 'ALL' : JSON.stringify(await waitingForStaff(db, at))
  const s = await getSettings(db)
  const started = (await all<{ order_id: number; start_date: string; created_at: string }>(db, `SELECT o.order_id, p.start_date, o.created_at
      FROM orders o JOIN passes p ON p.order_id = o.order_id JOIN pass_products y ON y.product_id = p.product_id AND y.unit = 'DAY' WHERE o.status = 'PENDING' AND o.due_at <= ?`, at))
    .filter((r) => seatStart(r.start_date, r.created_at, s) <= at).map((r) => r.order_id)
  const cond = `status = 'PENDING' AND due_at <= ?1 AND ((?2 <> 'ALL' AND order_id NOT IN (SELECT value FROM json_each(CASE WHEN ?2 = 'ALL' THEN '[]' ELSE ?2 END)))
    OR EXISTS (SELECT 1 FROM bookings x WHERE x.order_id = orders.order_id AND x.start_at <= ?1)
    OR EXISTS (SELECT 1 FROM passes x WHERE x.order_id = orders.order_id AND x.start_date < substr(?1, 1, 10))
    OR order_id IN (SELECT value FROM json_each(?3)))`
  const target = `SELECT order_id FROM orders WHERE ${cond}`
  if (!(await one(db, `${target} LIMIT 1`, at, keep, JSON.stringify(started)))) return
  const q = (sql: string) => db.prepare(sql).bind(at, keep, JSON.stringify(started))
  await run(env, wait, [
    q(`INSERT INTO notifications (user_id, noti_type, title, body, created_at)
       SELECT o.user_id, 'EXPIRED', '입금기한이 지나 취소되었습니다', s.name || ' 신청이 자동 취소되었습니다. 이미 입금하셨다면 문의해 주세요.', ?1
         FROM orders o LEFT JOIN bookings b ON b.order_id = o.order_id LEFT JOIN passes p ON p.order_id = o.order_id
         JOIN spaces s ON s.space_id = COALESCE(b.space_id, p.space_id)
        WHERE o.order_id IN (${target}) RETURNING noti_id, user_id, title, body`),
    q(`DELETE FROM slot_locks WHERE booking_id IN (SELECT booking_id FROM bookings WHERE order_id IN (${target}))`),
    q(`DELETE FROM pass_locks WHERE pass_id IN (SELECT pass_id FROM passes WHERE order_id IN (${target}))`),
    q(`UPDATE bookings SET status = 'CANCELLED', cancelled_at = ?1, cancel_reason = 'EXPIRED' WHERE order_id IN (${target})`),
    q(`UPDATE passes SET status = 'CANCELLED', cancelled_at = ?1, cancel_reason = 'EXPIRED' WHERE order_id IN (${target})`),
    q(`UPDATE orders SET status = 'EXPIRED' WHERE ${cond}`),
  ])
}

/** 입금 알림 원문(이름, 잔액 포함)을 보관하는 기간(일). 금액과 처리 이력은 남긴다 */
const DEPOSIT_RAW_KEEP_DAYS = 90
/** 환불을 마친 뒤 계좌번호와 예금주를 보관하는 기간(일) */
const REFUND_ACCOUNT_KEEP_DAYS = 30
/** 문의를 보관하는 기간(일). 문의 화면의 개인정보 안내에 적은 기간과 같아야 한다 */
const INQUIRY_KEEP_DAYS = 365

/**
 * "입금했어요"를 누른 뒤 하루 넘게 확인하지 않은 신청 수를 직원에게 하루 한 번 알린다. 취소는 직원이 판단한다.
 * 기준은 어제 9시까지 누른 신청이라, 낮에 하루가 지난 신청은 다음 날 아침에 알린다
 */
function claimWaitNoti(db: D1Database, at: string) {
  const day = at.slice(0, 10)
  return db.prepare(`INSERT INTO notifications (user_id, noti_type, title, body, created_at)
    SELECT u.user_id, 'CLAIM_WAIT', '입금 확인이 밀린 신청이 있습니다', '입금했다고 알린 지 하루가 넘은 신청이 ' || w.n || '건 있습니다. 통장을 보고 확정하거나, 입금이 없으면 취소해 주세요.', ?1
      FROM users u JOIN (SELECT count(*) AS n FROM orders WHERE status = 'CLAIMED' AND claimed_at <= ?2) w ON w.n > 0
     WHERE u.role IN ('STAFF','ADMIN') AND u.status = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM notifications x WHERE x.noti_type = 'CLAIM_WAIT' AND x.created_at >= ?3)
    RETURNING noti_id, user_id, title, body`).bind(at, `${addDays(day, -1)} 09:00:00`, `${day} 00:00:00`)
}

/** 5분마다 실행: 자동취소, 시작 전 알림, 만료 예정 알림, 밀린 입금 확인 알림, 지난 세션·환불계좌·입금 알림 원문·문의·탈퇴 회원 보관 정보 정리, 공기계 상태 확인 */
export async function scheduled(env: Env, wait: (p: Promise<unknown>) => void) {
  await expireOrders(env, wait)
  const db = env.DB
  const s = await getSettings(db)
  const at = now()
  const soon = addMinutes(at, Number(s.START_REMIND_MIN))
  const cond = `b.status = 'CONFIRMED' AND b.reminded_at IS NULL AND b.start_at > ?1 AND b.start_at <= ?2`
  const stmts = [
    db.prepare(`INSERT INTO notifications (user_id, noti_type, title, body, created_at)
      SELECT b.user_id, 'START_SOON', '곧 이용 시간입니다', s.name || ' ' || substr(b.start_at, 12, 5) || ' 시작입니다. 출입 방법은 공지를 확인해 주세요.', ?1
        FROM bookings b JOIN spaces s ON s.space_id = b.space_id WHERE ${cond} RETURNING noti_id, user_id, title, body`).bind(at, soon),
    db.prepare(`UPDATE bookings AS b SET reminded_at = ?1 WHERE ${cond}`).bind(at, soon),
    db.prepare('DELETE FROM user_sessions WHERE expires_at <= ?').bind(at),
    db.prepare('DELETE FROM login_attempts WHERE reset_at <= ?').bind(at),
    // 환불 금액, 은행, 처리 이력은 남긴다. 환불 대기(WAIT)는 송금에 필요하므로 지우지 않는다
    db.prepare(`UPDATE refunds SET account_enc = NULL, holder_name = NULL
      WHERE status = 'DONE' AND processed_at <= ? AND (account_enc IS NOT NULL OR holder_name IS NOT NULL)`)
      .bind(addMinutes(at, -REFUND_ACCOUNT_KEEP_DAYS * 24 * 60)),
    db.prepare('UPDATE bank_deposits SET raw_text = NULL WHERE created_at <= ? AND raw_text IS NOT NULL').bind(addMinutes(at, -DEPOSIT_RAW_KEEP_DAYS * 24 * 60)),
    db.prepare('DELETE FROM inquiries WHERE created_at <= ?').bind(addMinutes(at, -INQUIRY_KEEP_DAYS * 24 * 60)),
    db.prepare('DELETE FROM withdrawn_users WHERE delete_at <= ?').bind(at),
    ...deviceAlerts(db, at, s),
  ]
  // 새벽에 울리지 않도록 9시 이후에만 보내는 알림
  if (at.slice(11, 13) >= '09') {
    const last = addDays(at.slice(0, 10), Number(s.PASS_REMIND_DAYS))
    const pc = `p.status = 'ACTIVE' AND p.reminded_at IS NULL AND p.end_date >= substr(?1, 1, 10) AND p.end_date <= ?2
      AND EXISTS (SELECT 1 FROM pass_products x WHERE x.product_id = p.product_id AND x.unit = 'MONTH')`
    stmts.push(
      claimWaitNoti(db, at),
      db.prepare(`INSERT INTO notifications (user_id, noti_type, title, body, created_at)
        SELECT p.user_id, 'PASS_ENDING', '이용권이 곧 끝납니다', s.name || ' 이용권이 ' || p.end_date || '에 끝납니다. 계속 이용하려면 다시 신청해 주세요.', ?1
          FROM passes p JOIN spaces s ON s.space_id = p.space_id WHERE ${pc} RETURNING noti_id, user_id, title, body`).bind(at, last),
      db.prepare(`UPDATE passes AS p SET reminded_at = ?1 WHERE ${pc}`).bind(at, last),
    )
  }
  await run(env, wait, stmts)
}
