import { ApiError, type Ctx, type Env } from '../env.ts'
import { sendPush, type Noti } from './fcm.ts'
import { now } from './time.ts'

type Stmt = D1PreparedStatement
type Val = string | number | null

/*
 * 상태 변경은 batch(한 트랜잭션) 안에서 다음 순서로 처리한다.
 *   1) UPDATE ... WHERE status = 예전상태   ← 다른 사람이 먼저 처리했으면 0건
 *   2) 이력·알림 INSERT ... WHERE changes() > 0   ← 바로 앞 문장이 0건이면 같이 0건
 * changes()는 Oracle PL/SQL의 SQL%ROWCOUNT와 같은 역할이다. 문장 순서를 바꾸면 안 된다.
 */

export function audit(db: D1Database, userId: number | null, action: string, table: string, id: string | number, detail: string | null = null): Stmt {
  return db.prepare(`INSERT INTO audit_logs (user_id, action, target_table, target_id, detail, created_at)
    SELECT ?, ?, ?, ?, ?, ? WHERE changes() > 0`).bind(userId, action, table, String(id), detail, now())
}

export function notiUser(db: D1Database, userId: number, type: string, title: string, body: string): Stmt {
  return db.prepare(`INSERT INTO notifications (user_id, noti_type, title, body, created_at)
    SELECT ?, ?, ?, ?, ? WHERE changes() > 0 RETURNING noti_id, user_id, title, body`).bind(userId, type, title, body, now())
}

/** 직원과 최종관리자 모두에게. 여러 건이 들어가므로 batch의 마지막에 둔다. cond를 주면 그 조건일 때만 보낸다 */
/** 직원·최종관리자 모두에게 알림. 고객이 탈퇴해도 지워지지 않으므로 고객의 이름과 연락처를 넣지 않는다 */
export function notiStaff(db: D1Database, type: string, title: string, body: string, cond = '1 = 1', ...args: string[]): Stmt {
  return db.prepare(`INSERT INTO notifications (user_id, noti_type, title, body, created_at)
    SELECT user_id, ?, ?, ?, ? FROM users WHERE role IN ('STAFF','ADMIN') AND status = 'ACTIVE' AND changes() > 0 AND ${cond}
    RETURNING noti_id, user_id, title, body`).bind(type, title, body, now(), ...args)
}

/** batch를 실행하고, 저장된 알림이 있으면 응답 뒤에 푸시를 보낸다 */
export async function run(env: Env, wait: (p: Promise<unknown>) => void, stmts: Stmt[]): Promise<D1Result[]> {
  const res = await env.DB.batch(stmts)
  const notis = res.flatMap((r) => (r.results ?? []) as Noti[]).filter((r) => r.noti_id !== undefined)
  if (notis.length) wait(sendPush(env, notis))
  return res
}

export const waiter = (c: Ctx) => (p: Promise<unknown>) => {
  try { c.executionCtx.waitUntil(p) } catch { void p } // 테스트에는 executionCtx가 없음
}

/**
 * 바로 앞 문장이 0건이면 일부러 오류를 내서 batch 전체를 취소한다 (Oracle의 RAISE_APPLICATION_ERROR 후 ROLLBACK 역할).
 * 뒤에 DELETE가 여러 개 있으면 changes()가 매번 바뀌어 조건으로 쓸 수 없을 때 사용. runChecked가 409로 바꾼다
 */
export const abortIfNone = (db: D1Database): Stmt => db.prepare(`SELECT json(CASE WHEN changes() = 0 THEN 'abort' ELSE '1' END)`)

/** 첫 문장이 0건이면 다른 사람이 먼저 처리한 것 */
export async function runChecked(c: Ctx, stmts: Stmt[], message = '이미 처리되었거나 상태가 바뀌었습니다. 새로고침 후 확인해 주세요.') {
  const res = await run(c.env, waiter(c), stmts).catch((e) => {
    throw e instanceof Error && /malformed JSON/i.test(e.message) ? new ApiError(409, message) : e
  })
  if (!res[0].meta.changes) throw new ApiError(409, message)
  return res
}

export const isUnique = (e: unknown) => e instanceof Error && /UNIQUE constraint failed|PRIMARY KEY/i.test(e.message)

export async function all<T = Record<string, Val>>(db: D1Database, sql: string, ...args: Val[]): Promise<T[]> {
  return (await db.prepare(sql).bind(...args).all<T>()).results
}
export const one = <T = Record<string, Val>>(db: D1Database, sql: string, ...args: Val[]) => db.prepare(sql).bind(...args).first<T>()

export async function getSettings(db: D1Database): Promise<Record<string, string>> {
  const rows = await all<{ setting_key: string; setting_value: string }>(db, 'SELECT setting_key, setting_value FROM settings')
  return Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value]))
}

export interface Promo { promo_id: number; name: string; discount_rate: number; start_date: string; end_date: string | null }
export const activePromo = (db: D1Database, day: string) => one<Promo>(db,
  `SELECT promo_id, name, discount_rate, start_date, end_date FROM promotions
    WHERE use_yn = 'Y' AND start_date <= ?1 AND (end_date IS NULL OR end_date >= ?1) ORDER BY promo_id DESC LIMIT 1`, day)

/** 금액은 항상 서버가 계산. 할인액은 원 미만 버림 */
export function priceOf(list: number, promo: Promo | null) {
  const discount = promo ? Math.floor((list * promo.discount_rate) / 100) : 0
  return { list, discount, amount: list - discount }
}
