import type { Ctx } from '../env.ts'
import { all, one } from './db.ts'

const PAGE = 30

/** 목록 + 전체 건수. 정렬은 sql 안에 포함 */
export async function paged(c: Ctx, sql: string, ...args: (string | number | null)[]) {
  const page = Math.min(100_000, Math.max(1, Math.trunc(Number(c.req.query('page'))) || 1))
  const [list, cnt] = await Promise.all([
    all(c.env.DB, `${sql} LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, ...args),
    one<{ n: number }>(c.env.DB, `SELECT count(*) n FROM (${sql})`, ...args),
  ])
  return c.json({ list, total: cnt!.n, page, size: PAGE })
}

/** 검색어(q). %와 _는 글자 그대로 찾는다 */
export const like = (c: Ctx, change = (q: string) => q) => `%${change((c.req.query('q') ?? '').trim()).replace(/[\\%_]/g, '\\$&')}%`
