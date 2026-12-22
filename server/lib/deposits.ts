import type { Env } from '../env.ts'
import { all, getSettings, isUnique, notiStaff, one, run } from './db.ts'
import { confirmStmts, ORDER_SQL, type OrderRow } from './orders.ts'
import { addMinutes, now } from './time.ts'

export interface Deposit {
  deposit_id: number; device_id: number; raw_text: string | null; posted_at: string; direction: 'IN' | 'OUT' | 'UNKNOWN'
  amount: number | null; depositor_name: string | null; match_status: string; order_id: number | null; suggest_order_id: number | null; note: string | null
}
type Stmt = D1PreparedStatement
type Wait = (p: Promise<unknown>) => void

/** 신청하기 전에 먼저 보낸 입금도 이만큼은 인정(분) */
const EARLY_MIN = 60
/** 직원이 통장을 보고 먼저 확인한 경우를 가릴 때 폰과 서버의 시계 차이 허용(분) */
const CLOCK_MIN = 5
/** 취소된 신청을 후보로 보는 기간(분) */
const DEAD_MIN = 7 * 1440
/** CAPTURE로 받은 건. 나중에 LIVE로 바꿔도 지난 입금으로 확정하지 않도록 표시해 둔다 */
export const CAPTURED = '수집만 함'

/** 이름 비교용: 공백과 기호를 뺀다 */
export const normName = (s: string | null) => (s ?? '').normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()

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

/** 받은 입금 1건을 주문과 맞춘다. 여러 번 불러도 한 번만 처리된다 */
export async function matchDeposit(env: Env, wait: Wait, id: number): Promise<void> {
  const db = env.DB
  // 맞추는 사이 주문 상태가 바뀌면 다시 조회해서 판단한다
  for (let i = 0; i < 3; i++) {
    const mode = (await getSettings(db)).BANK_PUSH_MODE
    if (mode !== 'SHADOW' && mode !== 'LIVE') return
    const d = await one<Deposit>(db, 'SELECT * FROM bank_deposits WHERE deposit_id = ?', id)
    if (!d || d.match_status !== 'NEW' || d.direction !== 'IN' || d.amount === null) return

    const orders = await all<OrderRow & Record<string, never>>(db, `${ORDER_SQL} WHERE o.amount = ?1 AND o.created_at <= ?2 AND ${NO_DEPOSIT}
      AND ((o.confirmed_at IS NOT NULL AND o.confirm_method = 'STAFF' AND o.confirmed_at >= ?3)
        OR (o.confirmed_at IS NULL AND (o.status IN ('PENDING','CLAIMED') OR o.created_at >= ?4)))`,
      d.amount, addMinutes(d.posted_at, EARLY_MIN), addMinutes(d.posted_at, -CLOCK_MIN), addMinutes(d.posted_at, -DEAD_MIN))
    // 같은 알림이 다른 키로 다시 온 경우(공기계 2대, 토큰 재발급 뒤 재전송 포함). 같은 입금으로 다른 신청을 확정하지 않는다
    const again = await one(db, `SELECT 1 FROM bank_deposits WHERE raw_text = ? AND deposit_id < ? AND posted_at >= ? LIMIT 1`,
      d.raw_text, id, addMinutes(d.posted_at, -1440))
    let r: Decision = again ? { kind: 'UNMATCHED', note: '같은 내용의 알림이 먼저 들어옴. 중복인지 확인' } : decide(d.depositor_name, orders)
    if (r.kind === 'CONFIRM' && mode === 'SHADOW') r = { ...r, kind: 'SUGGEST', note: '자동 확정 대상(맞추기만 하는 중)' }

    if (r.kind === 'CONFIRM' || r.kind === 'LINK') {
      const auto = r.kind === 'CONFIRM'
      // 직원이 먼저 확인한 주문에는 연결만 하고 주문은 바꾸지 않는다
      const link = linkStmt(db, id, ['NEW'], 'AUTO', r.order, r.note, null)
      try {
        const res = await run(env, wait, auto ? [link, ...confirmStmts(db, r.order, null, true)] : [link])
        if (res[0].meta.changes) return
      } catch (e) {
        if (!isUnique(e)) throw e
      }
      continue
    }
    await run(env, wait, [
      db.prepare(`UPDATE bank_deposits SET match_status = ?, suggest_order_id = ?, note = ? WHERE deposit_id = ? AND match_status = 'NEW'`)
        .bind(r.kind, r.kind === 'SUGGEST' ? r.order.order_id : null, r.note, id),
      notiStaff(db, 'DEPOSIT_CHECK', '입금 내역을 확인해 주세요', `${d.depositor_name ?? '이름 없음'} ${d.amount.toLocaleString('ko-KR')}원 입금: ${r.note}`),
    ])
    return
  }
}

/** 저장은 됐는데 맞추기가 끝나지 않은 입금을 다시 처리 (5분 작업) */
export async function matchPending(env: Env, wait: Wait) {
  const rows = await all<{ deposit_id: number }>(env.DB, `SELECT deposit_id FROM bank_deposits
    WHERE match_status = 'NEW' AND direction = 'IN' AND note IS NULL ORDER BY deposit_id LIMIT 50`)
  for (const r of rows) await matchDeposit(env, wait, r.deposit_id)
}

/** 직원이 기존 입금 확인 화면에서 확정하면, 이름까지 같은 추천 입금도 함께 연결해 다른 주문에 다시 쓰이지 않게 한다 */
export async function attachSuggested(db: D1Database, o: OrderRow, by: number): Promise<Stmt[]> {
  const rows = (await all<{ deposit_id: number; depositor_name: string | null }>(db,
    `SELECT deposit_id, depositor_name FROM bank_deposits WHERE suggest_order_id = ? AND match_status = 'SUGGEST' AND amount = ?`, o.order_id, o.amount))
    .filter((d) => normName(d.depositor_name) === normName(o.depositor_name))
  return rows.length === 1 ? [linkStmt(db, rows[0].deposit_id, ['SUGGEST'], 'MANUAL', { ...o, status: 'PAID', res_status: o.res_status === 'CANCELLED' ? 'CANCELLED' : o.order_type === 'BOOKING' ? 'CONFIRMED' : 'ACTIVE' }, '입금 확인 화면에서 확인', by)] : []
}
