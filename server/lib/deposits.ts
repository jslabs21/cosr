import type { Env } from '../env.ts'
import { all, getSettings, isUnique, notiStaff, one, run } from './db.ts'
import { EARLY_MIN, normName } from './depositwait.ts'
import { confirmStmts, ORDER_SQL, type OrderRow } from './orders.ts'
import { addMinutes, now } from './time.ts'

export interface Deposit {
  deposit_id: number; device_id: number; raw_text: string | null; posted_at: string; direction: 'IN' | 'OUT' | 'UNKNOWN'
  amount: number | null; depositor_name: string | null; match_status: string; order_id: number | null; suggest_order_id: number | null; note: string | null
}
type Stmt = D1PreparedStatement
type Wait = (p: Promise<unknown>) => void

/** 직원이 통장을 보고 먼저 확인한 경우를 가릴 때 폰과 서버의 시계 차이 허용(분) */
const CLOCK_MIN = 5
/** 취소된 신청을 후보로 보는 기간(분) */
const DEAD_MIN = 7 * 1440
/** CAPTURE로 받은 건. 나중에 LIVE로 바꿔도 지난 입금으로 확정하지 않도록 표시해 둔다 */
export const CAPTURED = '수집만 함'

/** 아직 다른 입금과 연결되지 않은 주문 */
export const NO_DEPOSIT = 'NOT EXISTS (SELECT 1 FROM bank_deposits x WHERE x.order_id = o.order_id)'

const isWaiting = (o: OrderRow) => (o.status === 'PENDING' || o.status === 'CLAIMED') && o.res_status !== 'CANCELLED'

type Decision = { kind: 'CONFIRM' | 'LINK' | 'SUGGEST'; order: OrderRow; note: string } | { kind: 'UNMATCHED'; note: string }

/** 금액이 같은 주문 중에서 어떻게 처리할지 정한다. 자동 확정은 이름까지 같은 주문이 딱 1건일 때만 */
export function decide(name: string | null, sameAmount: OrderRow[]): Decision {
  const n = normName(name)
  const exact = n.length < 2 ? [] : sameAmount.filter((o) => normName(o.depositor_name) === n)
  // 직원이 먼저 확인한 주문도 함께 센다. 늦게 온 알림으로 같은 사람의 다른 신청을 확정하면 안 된다
  const live = exact.filter((o) => isWaiting(o) || o.confirmed_at)
  // 다른 고객의 취소된 신청도 이름·금액이 같으면 그쪽에 늦게 들어온 입금일 수 있다. 같은 고객의 재신청은 그대로 확정
  if (live.length === 1 && exact.some((o) => o.user_id !== live[0].user_id)) return { kind: 'SUGGEST', order: live[0], note: '다른 고객의 취소된 신청과 금액·이름이 같음. 누구의 입금인지 확인' }
  // 입금했다고 알리고 취소한 건은 환불해 줄 돈일 수 있다. 같은 고객이라도 새 신청에 쓰면 두 번 처리된다
  if (live.length === 1 && exact.some((o) => o !== live[0] && (o.status === 'CLAIMED' || o.status === 'REFUND_WAIT'))) return { kind: 'SUGGEST', order: live[0], note: '입금했다고 알린 취소 신청과 금액·이름이 같음. 어느 신청의 입금인지 확인' }
  if (live.length === 1) {
    return isWaiting(live[0]) ? { kind: 'CONFIRM', order: live[0], note: '금액과 이름이 같음' } : { kind: 'LINK', order: live[0], note: '직원이 먼저 확인한 신청' }
  }
  if (live.length > 1) return { kind: 'UNMATCHED', note: `금액과 이름이 같은 신청이 ${live.length}건` }
  if (exact.length === 1) return { kind: 'SUGGEST', order: exact[0], note: '취소된 신청에 들어온 입금. 환불이 필요한지 확인' }
  if (exact.length > 1) return { kind: 'UNMATCHED', note: `금액과 이름이 같은 취소된 신청이 ${exact.length}건` }
  const waiting = sameAmount.filter(isWaiting)
  // 은행이 긴 이름을 잘라 보내는 경우. 다른 사람일 수 있어 추천만 한다
  const part = n.length < 2 ? [] : waiting.filter((o) => { const m = normName(o.depositor_name); return m.length >= 2 && (m.startsWith(n) || n.startsWith(m)) })
  if (part.length === 1) return { kind: 'SUGGEST', order: part[0], note: '이름의 앞부분만 같음' }
  if (!part.length && waiting.length === 1) return { kind: 'SUGGEST', order: waiting[0], note: '금액만 같고 이름이 다름' }
  return { kind: 'UNMATCHED', note: waiting.length ? `금액이 같은 신청이 ${waiting.length}건` : '금액이 같은 신청이 없음' }
}

/**
 * 입금 내역을 주문에 연결하는 문장. 확정·환불 문장보다 앞에 두고, 뒤 문장은 changes() 조건으로 이어진다.
 * 입금 1건은 한 번만, 주문 1건에는 입금 1건만. 조회한 뒤 주문 상태가 바뀌었으면 0건이 된다.
 */
export function linkStmt(db: D1Database, id: number, from: string[], to: 'AUTO' | 'MANUAL', o: OrderRow, note: string | null, by: number | null): Stmt {
  const table = o.order_type === 'BOOKING' ? 'bookings' : 'passes'
  return db.prepare(`UPDATE bank_deposits SET match_status = ?1, order_id = ?2, note = ?3, handled_by = ?4, handled_at = ?5
    WHERE deposit_id = ?6 AND match_status IN (SELECT value FROM json_each(?7)) AND direction <> 'OUT'
      AND NOT EXISTS (SELECT 1 FROM bank_deposits x WHERE x.order_id = ?2)
      AND EXISTS (SELECT 1 FROM orders o JOIN ${table} r ON r.order_id = o.order_id WHERE o.order_id = ?2 AND o.status = ?8 AND r.status = ?9)`)
    .bind(to, o.order_id, note, by, now(), id, JSON.stringify(from), o.status, o.res_status)
}

/**
 * 받은 입금 1건을 주문과 맞춘다. 여러 번 불러도 한 번만 처리된다.
 * 직원 확인을 기다리는 입금도 다시 부를 수 있다: 입금한 뒤에 신청한 경우. 이때 직원 알림은 다시 보내지 않는다
 */
export async function matchDeposit(env: Env, wait: Wait, id: number): Promise<void> {
  const db = env.DB
  // 맞추는 사이 주문 상태가 바뀌면 다시 조회해서 판단한다
  for (let i = 0; i < 3; i++) {
    const mode = (await getSettings(db)).BANK_PUSH_MODE
    if (mode !== 'SHADOW' && mode !== 'LIVE') return
    const d = await one<Deposit>(db, 'SELECT * FROM bank_deposits WHERE deposit_id = ?', id)
    if (!d || !['NEW', 'SUGGEST', 'UNMATCHED'].includes(d.match_status) || d.direction !== 'IN' || d.amount === null) return

    const orders = await all<OrderRow & Record<string, never>>(db, `${ORDER_SQL} WHERE o.amount = ?1 AND o.created_at <= ?2 AND ${NO_DEPOSIT}
      AND ((o.confirmed_at IS NOT NULL AND o.confirm_method = 'STAFF' AND o.confirmed_at >= ?3)
        OR (o.confirmed_at IS NULL AND (o.status IN ('PENDING','CLAIMED') OR o.created_at >= ?4)))`,
      d.amount, addMinutes(d.posted_at, EARLY_MIN), addMinutes(d.posted_at, -CLOCK_MIN), addMinutes(d.posted_at, -DEAD_MIN))
    // 같은 알림이 다른 키로 다시 온 경우(공기계 2대, 토큰 재발급 뒤 재전송 포함). 같은 입금으로 다른 신청을 확정하지 않는다
    const again = await one(db, `SELECT 1 FROM bank_deposits WHERE raw_text = ? AND deposit_id < ? AND posted_at >= ? LIMIT 1`,
      d.raw_text, id, addMinutes(d.posted_at, -1440))
    let r: Decision = again ? { kind: 'UNMATCHED', note: '같은 내용의 알림이 먼저 들어옴. 중복인지 확인' } : decide(d.depositor_name, orders)
    if (r.kind === 'CONFIRM') {
      // 직원이 이 입금을 보고 이름이 다른 신청을 이미 확정했을 수 있다. 연결 기록이 없으니 추천만 한다
      const used = await one(db, `SELECT 1 FROM orders o WHERE o.amount = ? AND o.confirm_method = 'STAFF' AND o.confirmed_at >= ? AND ${NO_DEPOSIT} LIMIT 1`,
        d.amount, addMinutes(d.posted_at, -CLOCK_MIN))
      if (used) r = { ...r, kind: 'SUGGEST', note: '직원이 입금 연결 없이 확정한 같은 금액의 신청이 있음. 이미 쓴 입금인지 확인' }
      // 신청보다 먼저 들어온 입금은 이름과 금액을 아는 다른 사람이 맞춰 신청할 수 있다.
      // 회원 이름까지 같고, 그 회원정보가 입금보다 먼저 있던 것일 때만 확정 (이름을 바꾸고 신청하는 경우를 막음)
      else if (d.match_status !== 'NEW' || r.order.created_at > d.posted_at) {
        const u = await one(db, 'SELECT 1 FROM users WHERE user_id = ?1 AND created_at < ?2 AND COALESCE(updated_at, created_at) < ?2', r.order.user_id, d.posted_at)
        if (normName(r.order.user_name) !== normName(d.depositor_name)) r = { ...r, kind: 'SUGGEST', note: '입금한 뒤에 들어온 신청이고 회원 이름이 다름' }
        else if (!u) r = { ...r, kind: 'SUGGEST', note: '입금한 뒤에 가입했거나 회원정보를 바꾼 고객의 신청' }
      }
    }
    if (r.kind === 'CONFIRM' && mode === 'SHADOW') r = { ...r, kind: 'SUGGEST', note: '자동 확정 대상(맞추기만 하는 중)' }

    if (r.kind === 'CONFIRM' || r.kind === 'LINK') {
      const auto = r.kind === 'CONFIRM'
      // 직원이 먼저 확인한 주문에는 연결만 하고 주문은 바꾸지 않는다
      const link = linkStmt(db, id, [d.match_status], 'AUTO', r.order, r.note, null)
      try {
        const res = await run(env, wait, auto ? [link, ...confirmStmts(db, r.order, null, true)] : [link])
        if (res[0].meta.changes) return
      } catch (e) {
        if (!isUnique(e)) throw e
      }
      continue
    }
    const target = r.kind === 'SUGGEST' ? r.order.order_id : null
    if (d.match_status === r.kind && d.suggest_order_id === target) return
    await run(env, wait, [
      db.prepare(`UPDATE bank_deposits SET match_status = ?, suggest_order_id = ?, note = ? WHERE deposit_id = ? AND match_status = ?`)
        .bind(r.kind, target, r.note, id, d.match_status),
      ...(d.match_status === 'NEW' ? [notiStaff(db, 'DEPOSIT_CHECK', '입금 내역을 확인해 주세요', `${d.depositor_name ?? '이름 없음'} ${d.amount.toLocaleString('ko-KR')}원 입금: ${r.note}`)] : []),
    ])
    return
  }
}

/** 저장은 됐는데 맞추기가 끝나지 않은 입금과, 입금한 뒤에 신청이 들어온 입금을 다시 맞춘다 (5분 작업) */
export async function matchPending(env: Env, wait: Wait) {
  const rows = await all<{ deposit_id: number }>(env.DB, `SELECT deposit_id FROM bank_deposits
    WHERE match_status = 'NEW' AND direction = 'IN' AND note IS NULL ORDER BY deposit_id LIMIT 50`)
  // 추천한 주문이 이미 확정·환불 처리됐으면 그 입금은 쓰였을 수 있으므로 다시 맞추지 않는다
  rows.push(...await all<{ deposit_id: number }>(env.DB, `SELECT d.deposit_id FROM bank_deposits d LEFT JOIN orders s ON s.order_id = d.suggest_order_id
    WHERE d.match_status IN ('SUGGEST','UNMATCHED') AND d.direction = 'IN' AND d.posted_at >= ?1 AND COALESCE(s.status, 'PENDING') IN ('PENDING','CLAIMED','EXPIRED','CANCELLED')
      AND EXISTS (SELECT 1 FROM orders o WHERE o.amount = d.amount AND o.status IN ('PENDING','CLAIMED') AND o.created_at >= d.created_at) ORDER BY d.deposit_id LIMIT 50`,
    addMinutes(now(), -EARLY_MIN - 10)))
  for (const r of rows) await matchDeposit(env, wait, r.deposit_id)
}

/**
 * 직원이 다른 화면에서 확정·환불하면, 그 주문에 추천된 이름까지 같은 입금도 연결해 다른 주문에 다시 쓰이지 않게 한다.
 * status, res는 앞 문장들이 끝난 뒤의 주문·예약 상태. 연결되면 입금이 확인된 것이므로 확인자도 기록한다
 */
export async function attachSuggested(db: D1Database, o: OrderRow, by: number, status: string, res: string): Promise<Stmt[]> {
  const d = (await all<{ deposit_id: number; depositor_name: string | null }>(db,
    `SELECT deposit_id, depositor_name FROM bank_deposits WHERE suggest_order_id = ? AND match_status = 'SUGGEST' AND amount = ? ORDER BY deposit_id`, o.order_id, o.amount))
    .find((x) => normName(x.depositor_name) === normName(o.depositor_name))
  return d ? [
    linkStmt(db, d.deposit_id, ['SUGGEST'], 'MANUAL', { ...o, status, res_status: res }, '다른 화면에서 처리한 신청에 연결', by),
    db.prepare('UPDATE orders SET confirmed_by = ?, confirmed_at = ? WHERE order_id = ? AND confirmed_at IS NULL AND changes() > 0').bind(by, now(), o.order_id),
  ] : []
}

/** 등록된 은행 앱의 문구를 읽지 못했을 때. 한 시간에 한 번만 알린다 */
export function unreadNoti(db: D1Database, at: string): Stmt {
  return db.prepare(`INSERT INTO notifications (user_id, noti_type, title, body, created_at)
    SELECT user_id, 'DEPOSIT_UNREAD', '읽지 못한 은행 알림이 있습니다', '은행이 알림 문구를 바꿨을 수 있습니다. 통장을 직접 확인해 주세요.', ?1 FROM users
     WHERE role IN ('STAFF','ADMIN') AND status = 'ACTIVE' AND changes() > 0
       AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.noti_type = 'DEPOSIT_UNREAD' AND n.created_at > ?2)
    RETURNING noti_id, user_id, title, body`).bind(at, addMinutes(at, -60))
}
