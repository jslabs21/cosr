import { Hono } from 'hono'
import { ApiError, type AppEnv } from '../env.ts'
import { closeSession, countLogin, countPwChange, currentUser, ipKey, limitTry, openSession } from '../lib/auth.ts'
import { DUMMY_HASH, hashPassword, verifyPassword } from '../lib/crypto.ts'
import { abortIfNone, isUnique, one, runChecked } from '../lib/db.ts'
import { now } from '../lib/time.ts'
import { email, password, phone, readBody, text } from '../lib/validate.ts'
import { withdraw } from '../lib/withdraw.ts'

export const auth = new Hono<AppEnv>()

/** 가입 때 동의한 이용약관·개인정보처리방침의 버전. 확정한 약관을 올릴 때 시행일(예: 2027-02-01)로 바꾼다 */
const TERMS_VERSION = 'DRAFT'

auth.post('/signup', async (c) => {
  await limitTry(c, ipKey(c.req.header('cf-connecting-ip')))
  const b = await readBody(c)
  const mail = email(b), pw = password(b, 'password'), name = text(b, 'name', '이름', 50), tel = phone(b), at = now()
  if (b.agree_terms !== true || b.agree_privacy !== true) throw new ApiError(400, '이용약관과 개인정보처리방침에 동의해 주세요.')
  try {
    const r = await c.env.DB.prepare(`INSERT INTO users (email, password_hash, name, phone, role, created_at, terms_agreed_at, terms_version) VALUES (?1, ?2, ?3, ?4, 'CUSTOMER', ?5, ?5, ?6)`)
      .bind(mail, await hashPassword(pw), name, tel, at, TERMS_VERSION).run()
    return c.json({ token: await openSession(c, r.meta.last_row_id) }, 201)
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, '이미 가입된 이메일입니다.')
    throw e
  }
})

auth.post('/login', async (c) => {
  const b = await readBody(c)
  const mail = String(b.email ?? '').trim().toLowerCase().slice(0, 200)
  await limitTry(c, ipKey(c.req.header('cf-connecting-ip')))
  const clear = await countLogin(c, mail)
  const u = await one<{ user_id: number; password_hash: string; status: string }>(c.env.DB, 'SELECT user_id, password_hash, status FROM users WHERE email = ?', mail)
  const ok = await verifyPassword(String(b.password ?? '').slice(0, 100), u?.password_hash ?? DUMMY_HASH)
  if (!u || !ok || u.status === 'LEFT') throw new ApiError(401, '아이디 또는 비밀번호가 맞지 않습니다.')
  await clear.run()
  if (u.status === 'BLOCKED') throw new ApiError(403, '이용이 정지된 계정입니다. 직원에게 문의해 주세요.')
  return c.json({ token: await openSession(c, u.user_id) })
})

auth.post('/logout', async (c) => {
  await closeSession(c)
  return c.json({ ok: true })
})

/** 로그인하지 않았으면 user가 null */
auth.get('/me', async (c) => {
  const user = await currentUser(c)
  // [오픈 전 주석] 화면이 비밀번호 변경으로 보내지 않게 N으로 알린다. DB 값은 그대로 두므로, 오픈할 때 아래 한 줄을 지우면 아직 안 바꾼 계정부터 적용된다
  if (user) user.must_change_pw = 'N'
  return c.json({ user })
})

auth.put('/me', async (c) => {
  const u = await currentUser(c)
  if (!u) throw new ApiError(401, '로그인이 필요합니다.')
  const b = await readBody(c)
  await c.env.DB.prepare('UPDATE users SET name = ?, phone = ?, updated_at = ? WHERE user_id = ?').bind(text(b, 'name', '이름', 50), phone(b), now(), u.user_id).run()
  return c.json({ ok: true })
})

/** 비밀번호 변경. 다른 기기의 로그인과 푸시를 모두 해제한다. 지금 쓰는 앱은 변경 뒤 토큰을 다시 등록한다 */
auth.put('/me/password', async (c) => {
  const u = await currentUser(c)
  if (!u) throw new ApiError(401, '로그인이 필요합니다.')
  const b = await readBody(c)
  const next = password(b, 'new_password')
  if (typeof b.password !== 'string') throw new ApiError(400, '현재 비밀번호를 입력해 주세요.')
  const cur = b.password.slice(0, 100)
  const clear = await countPwChange(c, u.user_id)
  const row = await one<{ password_hash: string }>(c.env.DB, 'SELECT password_hash FROM users WHERE user_id = ?', u.user_id)
  if (!(await verifyPassword(cur, row!.password_hash))) throw new ApiError(400, '현재 비밀번호가 맞지 않습니다.')
  await clear.run()
  // 확인하는 사이 관리자가 비밀번호나 역할을 바꿨으면 덮어쓰지 않는다
  await runChecked(c, [
    c.env.DB.prepare(`UPDATE users SET password_hash = ?, must_change_pw = 'N', updated_at = ?
      WHERE user_id = ? AND password_hash = ? AND role = ? AND must_change_pw = ?`).bind(await hashPassword(next), now(), u.user_id, row!.password_hash, u.role, u.must_change_pw),
    abortIfNone(c.env.DB),
    c.env.DB.prepare('DELETE FROM user_sessions WHERE user_id = ? AND token_hash <> ?').bind(u.user_id, c.get('tokenHash')),
    c.env.DB.prepare('DELETE FROM device_tokens WHERE user_id = ?').bind(u.user_id),
  ])
  return c.json({ ok: true })
})

/** 고객 본인의 회원 탈퇴. 비밀번호 시도 횟수는 비밀번호 변경과 같이 센다 */
auth.post('/me/withdraw', async (c) => {
  const u = await currentUser(c)
  if (!u) throw new ApiError(401, '로그인이 필요합니다.')
  if (u.role !== 'CUSTOMER') throw new ApiError(403, '직원 계정의 탈퇴는 최종관리자에게 요청해 주세요.')
  const pw = (await readBody(c)).password
  if (typeof pw !== 'string' || !pw) throw new ApiError(400, '비밀번호를 입력해 주세요.')
  const clear = await countPwChange(c, u.user_id)
  const { password_hash } = (await one<{ password_hash: string }>(c.env.DB, 'SELECT password_hash FROM users WHERE user_id = ?', u.user_id))!
  if (!(await verifyPassword(pw.slice(0, 100), password_hash))) throw new ApiError(400, '비밀번호가 맞지 않습니다.')
  await clear.run()
  await withdraw(c, { ...u, status: 'ACTIVE', password_hash }, u)
  await closeSession(c)
  return c.json({ ok: true })
})
