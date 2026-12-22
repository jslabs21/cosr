import { all } from './db.ts'
import { addMinutes } from './time.ts'

/** 신청하기 전에 먼저 보낸 입금도 이만큼은 인정(분) */
export const EARLY_MIN = 60

/** 이름 비교용: 공백과 기호를 뺀다 */
export const normName = (s: string | null) => (s ?? '').normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()

/** 입금기한이 지났지만 직원 확인을 기다리는 입금이 있는 주문. 돈을 낸 고객의 예약이 취소되지 않도록 자동취소에서 뺀다 */
export async function waitingForStaff(db: D1Database, at: string): Promise<number[]> {
  const rows = await all<{ order_id: number; order_name: string; created_at: string; suggest_order_id: number | null; depositor_name: string | null; posted_at: string }>(db,
    `SELECT o.order_id, o.depositor_name AS order_name, o.created_at, d.suggest_order_id, d.depositor_name, d.posted_at
       FROM orders o JOIN bank_deposits d ON d.suggest_order_id = o.order_id OR (d.match_status = 'UNMATCHED' AND d.amount = o.amount)
      WHERE o.status = 'PENDING' AND o.due_at <= ? AND d.match_status IN ('SUGGEST','UNMATCHED')`, at)
  return [...new Set(rows.filter((r) => r.suggest_order_id === r.order_id
    || (normName(r.depositor_name).length >= 2 && normName(r.depositor_name) === normName(r.order_name) && r.created_at <= addMinutes(r.posted_at, EARLY_MIN)))
    .map((r) => r.order_id))]
}
