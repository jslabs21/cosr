import type { MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { ApiError, type AppEnv, type Ctx, type Role, type User } from '../env.ts'
import { newToken, sha256 } from './crypto.ts'
import { one } from './db.ts'
import { addMinutes, now } from './time.ts'

const COOKIE = 'cosr_session'
const DAYS = 14

/** 웹은 HttpOnly 쿠키, Android 앱은 Authorization 헤더로 로그인 상태를 보낸다 */
function readToken(c: Ctx): string | undefined {
  const h = c.req.header('authorization')
  return h?.startsWith('Bearer ') ? h.slice(7) : getCookie(c, COOKIE)
}

/** 새 세션을 만들고, 앱이면 토큰을 응답 본문으로 돌려준다 */
export async function openSession(c: Ctx, userId: number): Promise<string | undefined> {
  const token = newToken()
  const at = now()
  await c.env.DB.prepare('INSERT INTO user_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(sha256(token), userId, addMinutes(at, DAYS * 1440), at).run()
  if (c.req.header('x-client') === 'app') return token
  setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Strict', secure: new URL(c.req.url).protocol === 'https:', path: '/', maxAge: DAYS * 86400 })
}

export async function closeSession(c: Ctx) {
  const token = readToken(c)
  if (token) await c.env.DB.prepare('DELETE FROM user_sessions WHERE token_hash = ?').bind(sha256(token)).run()
  deleteCookie(c, COOKIE, { path: '/' })
}

export async function currentUser(c: Ctx): Promise<User | null> {
  const token = readToken(c)
  if (!token) return null
  const hash = sha256(token)
  c.set('tokenHash', hash)
  return one<User>(c.env.DB as D1Database, `SELECT u.user_id, u.email, u.name, u.phone, u.role, u.must_change_pw
    FROM user_sessions s JOIN users u ON u.user_id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'ACTIVE'`, hash, now()) as Promise<User | null>
}

/** 로그인과 역할 검사 (Spring Security의 hasRole 역할). 역할을 안 적으면 로그인만 확인 */
export function requireRole(...roles: Role[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = await currentUser(c)
    if (!user) throw new ApiError(401, '로그인이 필요합니다.')
    if (user.must_change_pw === 'Y') throw new ApiError(403, '임시 비밀번호를 먼저 변경해 주세요.')
    if (roles.length && !roles.includes(user.role)) throw new ApiError(403, '권한이 없습니다.')
    c.set('user', user)
    await next()
  }
}

/** 접속 IP별 제한 키. IPv6는 한 사용자가 주소를 계속 바꿀 수 있어 앞 64비트로 묶는다 */
export function ipKey(ip: string | undefined): string {
  if (!ip?.includes(':')) return `ip:${ip}`
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (v4) return `ip:${v4[1]}`
  const [head, tail] = ip.split('::')
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : []
  const all = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t]
  return `ip6:${all.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(':')}`
}

const PW_TRIES = 10
const PW_WINDOW_MIN = 15
export const loginKey = (mail: string) => sha256(`login:${mail}`)
export const pwChangeKey = (userId: number) => sha256(`pw:${userId}`)

/**
 * 비밀번호 대입 방지. LOGIN_LIMITER는 근사치라서 D1로 정확히 센다.
 * 동시에 보내도 10번을 넘지 못하도록 비밀번호를 확인하기 전에 먼저 1을 더하고, 맞으면 clearTries로 지운다.
 * 첫 시도부터 15분이 지나면 다시 1부터 센다. 이미 10번이면 저장하지 않으므로 잠금이 늘어나지 않는다.
 */
export async function countTry(db: D1Database, key: string) {
  const at = now()
  const row = await one(db, `INSERT INTO login_attempts (key_hash, try_count, reset_at) VALUES (?1, 1, ?2)
    ON CONFLICT (key_hash) DO UPDATE SET
      try_count = CASE WHEN reset_at <= ?3 THEN 1 ELSE try_count + 1 END,
      reset_at  = CASE WHEN reset_at <= ?3 THEN excluded.reset_at ELSE reset_at END
    WHERE reset_at <= ?3 OR try_count < ?4
    RETURNING try_count`, key, addMinutes(at, PW_WINDOW_MIN), at, PW_TRIES)
  if (!row) throw new ApiError(429, `비밀번호 시도가 너무 많습니다. 최대 ${PW_WINDOW_MIN}분 뒤에 다시 시도해 주세요.`)
}
export const clearTries = (db: D1Database, key: string) => db.prepare('DELETE FROM login_attempts WHERE key_hash = ?').bind(key)

/** 반복 요청 제한(근사치): 대량 로그인·가입·신청 방지 */
export async function limitTry(c: Ctx, ...keys: string[]) {
  for (const key of keys) {
    const r = await c.env.LOGIN_LIMITER?.limit({ key })
    if (r && !r.success) throw new ApiError(429, '시도가 너무 많습니다. 1분 뒤에 다시 시도해 주세요.')
  }
}
