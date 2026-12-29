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
    // [오픈 전 주석] 남이 정한 비밀번호(리셋·임시·관리자 입력)로 로그인하면 바꾸기 전까지 다른 기능을 막는다. 오픈할 때 풀 것
    // if (user.must_change_pw === 'Y') throw new ApiError(403, '비밀번호를 먼저 변경해 주세요.')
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

const PW_WINDOW_MIN = 15
const PW_TRIES = 10 // 한 접속 위치에서
const PW_TRIES_ALL = 50 // 아이디 하나에 대해 모든 위치를 합쳐서
const pwChangeKey = (userId: number) => sha256(`pw:${userId}`)

/**
 * 비밀번호 대입 방지. LOGIN_LIMITER는 근사치라서 D1로 정확히 센다.
 * 동시에 보내도 한도를 넘지 못하도록 비밀번호를 확인하기 전에 먼저 1을 더한다.
 * 첫 시도부터 15분이 지나면 다시 1부터 센다. 한도에 닿으면 저장하지 않으므로 잠금이 늘어나지 않는다.
 */
export async function countTry(db: D1Database, key: string, max: number, what = '비밀번호 시도가') {
  const at = now()
  const row = await one(db, `INSERT INTO login_attempts (key_hash, try_count, reset_at) VALUES (?1, 1, ?2)
    ON CONFLICT (key_hash) DO UPDATE SET
      try_count = CASE WHEN reset_at <= ?3 THEN 1 ELSE try_count + 1 END,
      reset_at  = CASE WHEN reset_at <= ?3 THEN excluded.reset_at ELSE reset_at END
    WHERE reset_at <= ?3 OR try_count < ?4
    RETURNING try_count`, key, addMinutes(at, PW_WINDOW_MIN), at, max)
  if (!row) throw new ApiError(429, `${what} 너무 많습니다. 최대 ${PW_WINDOW_MIN}분 뒤에 다시 시도해 주세요.`)
}

/**
 * 로그인 시도를 두 단계로 센다. 아이디는 추측하기 쉬워서 아이디만으로 잠그면 남이 일부러 잠글 수 있다.
 *   1) 아이디 + 접속 위치: 10번. 맞으면 지운다
 *   2) 아이디 전체: 50번. 1)을 통과한 시도만 세므로 한 위치가 다 쓰지 못한다
 * 없는 아이디도 똑같이 세어 가입 여부가 드러나지 않게 한다. 돌려주는 값은 맞았을 때 1)을 지우는 문장
 */
export async function countLogin(c: Ctx, id: string): Promise<D1PreparedStatement> {
  const db = c.env.DB, head = sha256(`login:${id}`)
  const here = `${head}:${sha256(`${id}|${ipKey(c.req.header('cf-connecting-ip'))}`)}`
  await countTry(db, here, PW_TRIES)
  try {
    await countTry(db, `${head}:all`, PW_TRIES_ALL)
  } catch (e) {
    // 전체 한도로 막힌 시도는 비밀번호를 확인하지 않았으므로 1)에서 더한 1을 되돌린다
    await db.batch([
      db.prepare('DELETE FROM login_attempts WHERE key_hash = ? AND try_count <= 1').bind(here),
      db.prepare('UPDATE login_attempts SET try_count = try_count - 1 WHERE key_hash = ? AND try_count > 1').bind(here),
    ])
    throw e
  }
  return db.prepare('DELETE FROM login_attempts WHERE key_hash = ?').bind(here)
}

export async function countPwChange(c: Ctx, userId: number): Promise<D1PreparedStatement> {
  const key = pwChangeKey(userId)
  await countTry(c.env.DB, key, PW_TRIES)
  return c.env.DB.prepare('DELETE FROM login_attempts WHERE key_hash = ?').bind(key)
}

/** 관리자가 비밀번호를 새로 정했을 때 그 계정의 시도 기록을 모두 지운다 (';'는 ':' 바로 다음 글자) */
export function clearTries(db: D1Database, id: string, userId: number): D1PreparedStatement {
  const head = sha256(`login:${id}`)
  return db.prepare('DELETE FROM login_attempts WHERE (key_hash >= ? AND key_hash < ?) OR key_hash = ?').bind(`${head}:`, `${head};`, pwChangeKey(userId))
}

/** 반복 요청 제한(근사치): 대량 로그인·가입·신청 방지 */
export async function limitTry(c: Ctx, ...keys: string[]) {
  for (const key of keys) {
    const r = await c.env.LOGIN_LIMITER?.limit({ key })
    if (r && !r.success) throw new ApiError(429, '시도가 너무 많습니다. 1분 뒤에 다시 시도해 주세요.')
  }
}
