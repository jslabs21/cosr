import { ApiError, type Ctx, type User } from '../env.ts'
import { clearTries } from './auth.ts'
import { abortIfNone, audit, one, runChecked, waiter } from './db.ts'
import { expireOrders } from './orders.ts'
import { now } from './time.ts'

/** 탈퇴 회원 정보를 따로 보관하는 기간(년). 개인정보처리방침에 적은 기간과 같아야 한다 */
const KEEP_YEARS = 5

/** 탈퇴를 마친 회원의 아이디(left#회원번호). '#'이 있고 '@'가 없어 가입이나 직원 등록으로는 만들 수 없다 */
export const isGone = (email: string) => email.startsWith('left#')

/** 이 중 하나라도 있으면 탈퇴할 수 없다. ?1은 현재 일시, ?2는 회원 */
const BUSY = [
  ['입금 전인 신청', `o.status = 'PENDING'`],
  ['입금 확인을 기다리는 신청', `o.status = 'CLAIMED'`],
  ['환불이 끝나지 않은 건', `o.status = 'REFUND_WAIT'`],
  ['이용이 끝나지 않은 예약', `b.status = 'CONFIRMED' AND b.end_at > ?1`],
  ['이용이 끝나지 않은 이용권', `p.status = 'ACTIVE' AND p.end_date >= substr(?1, 1, 10)`],
] as const
const MINE = 'FROM orders o LEFT JOIN bookings b ON b.order_id = o.order_id LEFT JOIN passes p ON p.order_id = o.order_id WHERE o.user_id = ?2'

/**
 * 회원 탈퇴. 고객 본인과 관리자가 같이 쓰며 되돌릴 수 없다. (관리자 화면에서 본인을 탈퇴시킬 수 없으므로 최종관리자는 항상 한 명 이상 남는다)
 * 회원 행은 주문과 이력이 가리키므로 지우지 않고 알아볼 수 없는 값으로 바꾼다.
 * password_hash를 넘기면 비밀번호를 확인한 뒤 바뀌지 않았을 때만 처리한다.
 */
export async function withdraw(c: Ctx, t: { user_id: number; email: string; role: string; status: string; password_hash?: string }, by: User) {
  const db = c.env.DB, id = t.user_id
  await expireOrders(c.env, waiter(c)) // 입금기한이 지난 신청 때문에 막히지 않게
  const at = now()
  const busy = (await one<Record<string, number>>(db, `SELECT ${BUSY.map(([, cond], i) => `COUNT(CASE WHEN ${cond} THEN 1 END) AS n${i}`).join(', ')} ${MINE}`, at, id))!
  const why = BUSY.flatMap(([label], i) => (busy[`n${i}`] ? [`${label} ${busy[`n${i}`]}건`] : []))
  if (why.length) throw new ApiError(409, `아직 끝나지 않은 건이 있어 탈퇴할 수 없습니다. ${why.join(', ')}`)

  await runChecked(c, [
    // 확인한 뒤 새 신청이 들어왔거나, 대상이나 처리하는 사람의 상태가 바뀌었으면 0건
    db.prepare(`UPDATE users SET status = 'LEFT', updated_at = ?1 WHERE user_id = ?2 AND role = ?3 AND status = ?4 AND (?5 IS NULL OR password_hash = ?5)
      AND EXISTS (SELECT 1 FROM users m WHERE m.user_id = ?6 AND m.role = ?7 AND m.status = 'ACTIVE')
      AND NOT EXISTS (SELECT 1 ${MINE} AND (${BUSY.map(([, cond]) => `(${cond})`).join(' OR ')}))`)
      .bind(at, id, t.role, t.status, t.password_hash ?? null, by.user_id, by.role),
    abortIfNone(db),
    // 주문은 분쟁 때, 작업 이력은 처리한 직원을 확인할 때 필요하다. 둘 다 없으면 보관하지 않는다
    db.prepare(`INSERT INTO withdrawn_users (user_id, email, name, phone, depositors, left_at, delete_at)
      SELECT user_id, email, name, phone, (SELECT json_group_object(order_id, depositor_name) FROM orders WHERE user_id = ?2), ?1, datetime(?1, '+${KEEP_YEARS} years')
        FROM users WHERE user_id = ?2 AND (EXISTS (SELECT 1 FROM orders WHERE user_id = ?2) OR EXISTS (SELECT 1 FROM audit_logs WHERE user_id = ?2))`).bind(at, id),
    db.prepare(`UPDATE users SET email = 'left#' || user_id, name = '탈퇴회원', phone = '0', password_hash = '', must_change_pw = 'N' WHERE user_id = ?`).bind(id),
    audit(db, by.user_id, '회원탈퇴', 'users', id, by.user_id === id ? '본인 신청' : '관리자 처리'),
    db.prepare(`UPDATE orders SET depositor_name = '탈퇴회원' WHERE user_id = ?`).bind(id),
    db.prepare('UPDATE bank_deposits SET depositor_name = NULL WHERE order_id IN (SELECT order_id FROM orders WHERE user_id = ?)').bind(id),
    ...['user_sessions', 'device_tokens', 'notifications'].map((table) => db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(id)),
    clearTries(db, t.email, id),
  ], '처리하는 사이 새 신청이 들어왔거나 회원 정보가 바뀌었습니다. 새로고침 후 다시 확인해 주세요.')
}
