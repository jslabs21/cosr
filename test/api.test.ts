import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { ipKey } from '../server/lib/auth.ts'
import { scheduled } from '../server/lib/orders.ts'
import { setNow, setup } from './helper.ts'

let t: Awaited<ReturnType<typeof setup>>
let a: string, b: string, staff: string, admin: string
const START = '2027-01-05 08:30:00' // 화요일

beforeAll(async () => {
  setNow(START)
  t = await setup()
  ;[a, b, staff, admin] = await Promise.all(['a@t.co', 'b@t.co', 'staff@t.co', 'admin@t.co'].map(t.login))
  await t.db.prepare(`UPDATE user_sessions SET expires_at = '2099-01-01 00:00:00'`).run() // 날짜를 옮기는 테스트용
})
afterAll(async () => { vi.useRealTimers(); await t.mf.dispose() })
beforeEach(async () => {
  setNow(START)
  await t.db.batch(['slot_locks', 'pass_locks', 'refunds', 'bookings', 'passes', 'orders', 'promotions', 'space_closures', 'notifications', 'audit_logs', 'inquiries', 'login_attempts', 'withdrawn_users'].map((x) => t.db.prepare(`DELETE FROM ${x}`)))
  await t.db.prepare(`UPDATE settings SET setting_value = CASE setting_key WHEN 'OPEN_TIME' THEN '00:00' ELSE '24:00' END WHERE setting_key IN ('OPEN_TIME','CLOSE_TIME')`).run()
})

const AGREE = { agree_terms: true, agree_privacy: true }
const DAY_PRODUCT = { grade_id: 1, name: '일반석 하루', unit: 'DAY', price: 20000 }
const hourly = (o = {}) => ({ space_id: 1, date: '2027-01-07', start_hour: 10, hours: 2, price_type: 'HOUR', depositor_name: '홍길동', ...o })
const book = (tk: string, o = {}) => t.call(tk, 'POST', '/api/my/bookings', hourly(o))
const pass = (tk: string, o = {}) => t.call(tk, 'POST', '/api/my/passes', { space_id: 3, product_id: 1, start_date: '2027-01-10', depositor_name: '홍길동', ...o })
const order = async (id: number) => t.db.prepare('SELECT * FROM orders WHERE order_id = ?').bind(id).first<any>()
const cron = () => scheduled(t.env, () => {})
/** 환불 처리 화면에서 본 계좌의 버전 */
const version = async (rid: unknown) => (await t.call(staff, 'GET', `/api/admin/refunds/${rid}/account`)).body.version as string
const ACC = { bank_name: '국민', account_no: '123-456-789', holder_name: '홍길동' }

describe('로그인과 권한', () => {
  test('가입, 중복 이메일, 틀린 비밀번호', async () => {
    const u = { email: 'New@T.co', password: 'abcd1234', name: '새고객', phone: '010-1234-5678' }
    for (const o of [{}, { agree_terms: true }, { agree_terms: true, agree_privacy: 'true' }]) expect((await t.call(null, 'POST', '/api/signup', { ...u, ...o })).body.message).toBe('이용약관과 개인정보처리방침에 동의해 주세요.')
    const r = await t.call(null, 'POST', '/api/signup', { ...u, ...AGREE })
    expect(r.status).toBe(201)
    expect(await t.db.prepare(`SELECT terms_agreed_at, terms_version FROM users WHERE email = 'new@t.co'`).first()).toEqual({ terms_agreed_at: START, terms_version: 'DRAFT' })
    expect((await t.call(r.body.token, 'GET', '/api/me')).body.user).toMatchObject({ email: 'new@t.co', role: 'CUSTOMER', phone: '01012345678' })
    expect((await t.call(null, 'POST', '/api/signup', { ...u, ...AGREE, role: 'ADMIN' })).status).toBe(409)
    expect((await t.call(null, 'POST', '/api/login', { email: 'new@t.co', password: 'x' })).status).toBe(401)
  })
  test('웹은 HttpOnly 쿠키, x-client 없는 변경 요청은 거부', async () => {
    const { app } = await import('../server/index.ts')
    const send = (h: Record<string, string>) => app.request('https://x/api/login', { method: 'POST', body: JSON.stringify({ email: 'a@t.co', password: 'password1' }), headers: h }, t.env)
    const ok = await send({ 'x-client': 'web' })
    expect(ok.headers.get('set-cookie')).toMatch(/HttpOnly; Secure; SameSite=Strict/)
    expect(await ok.json()).toEqual({})
    expect((await send({})).status).toBe(403)
  })
  test('역할별 접근', async () => {
    for (const p of ['/api/admin/orders', '/api/admin/users', '/api/admin/dashboard']) {
      expect((await t.call(null, 'GET', p)).status).toBe(401)
      expect((await t.call(a, 'GET', p)).status).toBe(403)
      expect((await t.call(staff, 'GET', p)).status).toBe(200)
    }
    for (const p of ['/api/admin/settings', '/api/admin/staff', '/api/admin/promotions', '/api/admin/audit']) {
      expect((await t.call(staff, 'GET', p)).status).toBe(403)
      expect((await t.call(admin, 'GET', p)).status).toBe(200)
    }
    const space = { space_type: 'ROOM', branch_id: 1, name: 'X', capacity: 1, hourly_price: 1, sort_no: 0 }
    expect((await t.call(staff, 'POST', '/api/admin/spaces', space)).status).toBe(403)
  })
  // [오픈 전 주석] 오픈할 때 바꾸기 전 요청은 403, /me의 must_change_pw는 Y로 되돌린다
  test('임시 비밀번호로 로그인해도 바로 쓸 수 있고, 직원은 관리자 계정을 못 건드림', async () => {
    const r = await t.call(admin, 'POST', '/api/admin/staff', { email: 's2@t.co', name: '직원2', phone: '01011112222' })
    const tk = (await t.call(null, 'POST', '/api/login', { email: 's2@t.co', password: r.body.temp_password })).body.token
    expect((await t.call(tk, 'GET', '/api/admin/orders')).status).toBe(200)
    // 현재 비밀번호가 문자열이 아니면 거절
    for (const password of [[r.body.temp_password], undefined]) expect((await t.call(tk, 'PUT', '/api/me/password', { password, new_password: r.body.temp_password })).status).toBe(400)
    expect((await t.call(tk, 'GET', '/api/admin/orders')).status).toBe(200)
    expect((await t.call(tk, 'PUT', '/api/me/password', { password: r.body.temp_password, new_password: 'newpass12' })).status).toBe(200)
    expect((await t.call(tk, 'GET', '/api/admin/orders')).status).toBe(200)
    expect((await t.call(tk, 'POST', '/api/admin/users/1/reset-password')).status).toBe(404)
    expect((await t.call(admin, 'PUT', '/api/admin/users/2/status', { status: 'ACTIVE' })).status).toBe(200)
    expect((await t.call(tk, 'PUT', '/api/admin/users/2/status', { status: 'BLOCKED' })).status).toBe(404)
  })
  test('S9 비밀번호 시도는 아이디와 접속 위치별로 15분에 10번까지', async () => {
    const enter = (email: string, password = 'wrong') => t.call(null, 'POST', '/api/login', { email, password })
    await t.db.prepare('DELETE FROM login_attempts').run()
    // 있는 계정과 없는 계정이 같은 응답. 동시에 보내도 10번까지만 확인
    for (const mail of ['b@t.co', 'none@t.co']) {
      const r = (await Promise.all(Array.from({ length: 14 }, () => enter(mail)))).map((x) => x.status)
      expect([r.filter((x) => x === 401).length, r.filter((x) => x === 429).length]).toEqual([10, 4])
    }
    expect((await enter(' B@T.co', 'password1')).status).toBe(429) // 대소문자·공백을 바꿔도 같은 계정
    expect((await enter('a@t.co', 'password1')).status).toBe(200) // 다른 계정은 영향 없음
    expect((await t.call(b, 'GET', '/api/me')).body.user.email).toBe('b@t.co') // 이미 로그인된 기기는 유지
    expect(await t.val(`SELECT count(*) FROM login_attempts WHERE key_hash LIKE '%@%'`)).toBe(0)
    setNow('2027-01-05 08:44:59')
    expect((await enter('b@t.co', 'password1')).status).toBe(429)
    setNow('2027-01-05 08:45:00') // 잠긴 동안 더 시도해도 늘어나지 않음
    expect((await enter('b@t.co', 'password1')).status).toBe(200)
    await cron() // 기한이 지난 기록만 삭제. 방금 로그인한 b의 전체 횟수 1건은 남음
    expect(await t.val('SELECT sum(try_count) FROM login_attempts')).toBe(1)
    setNow('2027-01-05 09:00:00')
    await cron()
    expect(await t.val('SELECT count(*) FROM login_attempts')).toBe(0)
  })
  test('S9 맞으면 횟수 초기화, 리셋하면 바로 로그인, 비밀번호 변경도 제한', async () => {
    const mail = 'lock@t.co', enter = (password: string) => t.call(null, 'POST', '/api/login', { email: mail, password })
    const tk = (await t.call(null, 'POST', '/api/signup', { email: mail, password: 'abcd1234', name: '잠금', phone: '01012341234', ...AGREE })).body.token
    for (let n = 0; n < 2; n++) {
      for (let i = 0; i < 9; i++) expect((await enter('x')).status).toBe(401)
      expect((await enter('abcd1234')).status).toBe(200)
    }
    for (let i = 0; i < 10; i++) expect((await t.call(tk, 'PUT', '/api/me/password', { password: 'x', new_password: 'newpass12' })).status).toBe(400)
    expect((await t.call(tk, 'PUT', '/api/me/password', { password: 'abcd1234', new_password: 'newpass12' })).status).toBe(429)
    for (let i = 0; i < 10; i++) await enter('x')
    expect((await enter('abcd1234')).status).toBe(429)
    const id = await t.val(`SELECT user_id FROM users WHERE email = '${mail}'`)
    expect((await t.call(staff, 'POST', `/api/admin/users/${id}/reset-password`)).body).toEqual({ ok: true })
    const r = await enter(mail) // 리셋 비밀번호는 아이디와 같다
    expect(r.status).toBe(200)
    expect((await t.call(r.body.token, 'GET', '/api/my/orders')).status).toBe(200)
    const change = async (password: string, new_password: string) => (await t.call(r.body.token, 'PUT', '/api/me/password', { password, new_password })).status
    expect(await change(mail, 'abc')).toBe(400)
    expect(await change(mail, mail)).toBe(200) // 현재와 같은 비밀번호도 쓸 수 있다
    expect((await t.call(r.body.token, 'GET', '/api/my/orders')).status).toBe(200)
    expect(await change(mail, '1234')).toBe(200)
    expect((await enter('1234')).status).toBe(200)
  })
  test('S9 한 위치가 잠겨도 다른 위치는 로그인, 아이디 전체는 50번까지', async () => {
    const { app } = await import('../server/index.ts')
    const from = async (ip: string, email: string, password = 'wrong') => (await app.request('https://x/api/login', { method: 'POST', body: JSON.stringify({ email, password }), headers: { 'x-client': 'app', 'cf-connecting-ip': ip } }, t.env)).status
    const hit = async (n: number, ip: string, id: string) => (await Promise.all(Array.from({ length: n }, () => from(ip, id)))).filter((x) => x === 401).length
    await t.db.prepare('DELETE FROM login_attempts').run()
    expect(await hit(25, '1.1.1.1', 'b@t.co')).toBe(10)
    expect(await from('1.1.1.1', 'b@t.co', 'password1')).toBe(429)
    expect(await from('2.2.2.2', 'b@t.co', 'password1')).toBe(200) // 막힌 15번은 전체 횟수에 들어가지 않음
    expect(await t.val('SELECT max(try_count) FROM login_attempts')).toBe(11)
    expect(await hit(10, '2001:db8:1:2::1', 'b@t.co')).toBe(10)
    expect(await hit(1, '2001:db8:1:2::9', 'b@t.co')).toBe(0) // IPv6는 /64로 묶음
    let n = 21
    for (const ip of ['3.3.3.3', '4.4.4.4', '5.5.5.5']) n += await hit(12, ip, 'b@t.co')
    expect(n).toBe(50)
    // 전체 한도로 막힌 시도는 위치별 횟수에 남지 않는다
    const before = await t.val('SELECT count(*) || sum(try_count) FROM login_attempts')
    for (const ip of ['6.6.6.6', '5.5.5.5', '2.2.2.2']) expect(await from(ip, 'b@t.co', 'password1')).toBe(429)
    expect(await hit(15, '6.6.6.6', 'b@t.co')).toBe(0)
    expect(await t.val('SELECT count(*) || sum(try_count) FROM login_attempts')).toBe(before)
    expect(await from('6.6.6.6', 'a@t.co', 'password1')).toBe(200)
    // 새 비밀번호를 넣으면 그 아이디의 기록만 모두 풀림
    expect((await t.call(staff, 'PUT', '/api/admin/users/4', { password: 'password1' })).status).toBe(200)
    expect(await from('1.1.1.1', 'b@t.co', 'password1')).toBe(200)
    await t.db.prepare(`UPDATE users SET must_change_pw = 'N' WHERE user_id = 4`).run()
    b = await t.login('b@t.co')
    await t.db.prepare(`UPDATE user_sessions SET expires_at = '2099-01-01 00:00:00'`).run()
  })
  test('이메일이 아닌 아이디로 직원 등록과 로그인', async () => {
    for (const email of ['abc', '한글아이디', "a'--1", 'a b c d']) expect((await t.call(admin, 'POST', '/api/admin/staff', { email, name: '직원', phone: '01011112222' })).status).toBe(400)
    const r = await t.call(admin, 'POST', '/api/admin/staff', { email: 'Tester1', name: '직원', phone: '01011112222' })
    expect(r.status).toBe(201)
    expect((await t.call(null, 'POST', '/api/login', { email: ' tester1', password: r.body.temp_password })).status).toBe(200)
    expect((await t.call(null, 'POST', '/api/signup', { email: 'tester2', password: 'abcd1234', name: '고객', phone: '01011112222', ...AGREE })).status).toBe(400) // 고객 가입은 이메일만
  })
  test('회원 검색: user_id·아이디·이메일·이름·휴대폰, 상태와 관리유형', async () => {
    const ids = async (tk: string, qs: string) => (await t.call(tk, 'GET', `/api/admin/users?${qs}`)).body.list.map((u: any) => u.user_id)
    await t.db.prepare(`INSERT INTO users (user_id, email, password_hash, name, phone, role, status) VALUES
      (800, 'boss1', 'NO_LOGIN', '박대표', '01055556666', 'ADMIN', 'ACTIVE'), (801, 'find@t.co', 'NO_LOGIN', '최고객', '01000008007', 'CUSTOMER', 'LEFT'), (8007, 'other1', 'NO_LOGIN', '오직원', '01012340000', 'STAFF', 'BLOCKED')`).run()
    for (const [q, id] of [['800', 800], ['boss1', 800], ['BOSS1', 800], ['박대표', 800], ['010-5555-6666', 800], ['find@', 801]] as const) expect([q, (await ids(admin, `q=${encodeURIComponent(q)}`))[0]]).toEqual([q, id])
    expect(await ids(admin, 'q=8007')).toEqual([8007, 801]) // user_id가 같은 회원이 먼저, 휴대폰에 들어 있는 회원이 다음
    expect(await ids(admin, 'q=80&role=ADMIN')).toEqual([])
    expect(await ids(admin, 'role=ADMIN')).toEqual([800, 1])
    expect(await ids(admin, 'status=LEFT&role=CUSTOMER')).toEqual([801])
    expect(await ids(admin, 'status=BLOCKED&role=STAFF')).toEqual([8007])
    // 직원은 관리유형을 바꿔 보내도 고객만 보인다
    for (const qs of ['q=800', 'q=boss1', 'role=ADMIN&q=boss1', 'role=STAFF&q=8007&status=BLOCKED']) expect((await ids(staff, qs)).filter((x: number) => x !== 801)).toEqual([])
    await t.db.prepare('DELETE FROM users WHERE user_id IN (800, 801, 8007)').run()
  })
  test('회원 수정: 아이디·수정일자 외 모든 항목, 보낸 것만 변경', async () => {
    // 비밀번호 없이 만든 계정은 관리자가 비밀번호를 넣어야 로그인된다
    await t.db.prepare(`INSERT INTO users (user_id, email, password_hash, name, phone, role) VALUES (900, 'nopw1', 'NO_LOGIN', '새회원', '01000000000', 'CUSTOMER')`).run()
    const put = (tk: string, id: number, body: any) => t.call(tk, 'PUT', `/api/admin/users/${id}`, body), row = (id = 900) => t.db.prepare('SELECT * FROM users WHERE user_id = ?').bind(id).first<any>()
    const enter = (password: string) => t.call(null, 'POST', '/api/login', { email: 'nopw1', password })
    for (const pw of ['NO_LOGIN', '']) expect((await enter(pw)).status).toBe(401)
    expect((await row()).updated_at).toBeNull()

    expect((await put(staff, 900, { name: '바꾼이름', phone: '010-9999-8888', created_at: '2026-12-01', email: 'hack@t.co', updated_at: 'x', user_id: 1 })).status).toBe(200)
    expect(await row()).toMatchObject({ email: 'nopw1', name: '바꾼이름', phone: '01099998888', role: 'CUSTOMER', updated_at: START })
    expect((await row()).created_at).toMatch(/^2026-12-01 \d\d:/)
    for (const bad of [{}, { name: '바꾼이름' }, { name: '' }, { phone: 'x' }, { status: 'X' }, { created_at: '2027-02-30' }, { created_at: '2027-01-06' }, { password: '' }, { password: 'abc' }]) expect([bad, (await put(admin, 900, bad)).status]).toEqual([bad, 400])
    expect((await put(admin, 900, { role: 'BOSS' })).status).toBe(400)

    // 남이 넣은 비밀번호는 다음 로그인 때 반드시 변경
    expect((await put(staff, 900, { password: 'staffset1', must_change_pw: 'N' })).status).toBe(200)
    const s1 = await enter('staffset1')
    const must = (id: number) => t.val(`SELECT must_change_pw FROM users WHERE user_id = ${id}`)
    expect(await must(900)).toBe('Y') // DB에는 표시가 남는다
    expect((await t.call(s1.body.token, 'GET', '/api/me')).body.user.must_change_pw).toBe('N')
    expect((await put(admin, 900, { password: 'adminset1' })).status).toBe(200)
    expect((await t.call(s1.body.token, 'GET', '/api/me')).body.user).toBeNull() // 기존 로그인 해제
    const s2 = (await enter('adminset1')).body.token
    expect((await t.call(s2, 'GET', '/api/me')).body.user.must_change_pw).toBe('N')
    expect(JSON.stringify((await t.call(admin, 'GET', '/api/admin/users?q=nopw1')).body)).not.toMatch(/password_hash|scrypt|adminset1/)
    expect(await t.val(`SELECT group_concat(detail, '|') FROM audit_logs WHERE action = '회원수정'`)).toBe('이름, 휴대폰, 가입일|비밀번호|비밀번호')

    // 권한: 직원은 고객만, 역할은 최종관리자만, 본인의 역할·상태는 불가
    expect((await put(a, 900, { name: 'x' })).status).toBe(403)
    for (const id of [1, 2, 99999]) expect((await put(staff, id, { name: 'x' })).status).toBe(404)
    expect((await put(staff, 900, { role: 'ADMIN' })).status).toBe(403)
    await t.db.prepare(`UPDATE users SET status = 'LEFT' WHERE user_id = 900`).run() // 탈퇴 처리 기능이 생기기 전에 상태만 바꾼 회원
    expect((await put(staff, 900, { status: 'ACTIVE' })).status).toBe(403) // 탈퇴를 되돌리는 것은 최종관리자만
    expect((await put(admin, 900, { status: 'ACTIVE' })).status).toBe(200)
    for (const body of [{ role: 'STAFF' }, { status: 'BLOCKED' }, { password: 'abc' }]) expect((await put(admin, 1, body)).status).toBe(400)
    expect((await put(admin, 1, { name: '관리자2', role: 'ADMIN', status: 'ACTIVE' })).status).toBe(200)
    // 본인 비밀번호도 새 값만 넣어 바꾼다. 지금 로그인은 유지, 다른 기기는 로그아웃, 다시 바꿀 필요 없음
    const other = await t.login('admin@t.co')
    expect((await put(admin, 1, { password: '1234' })).status).toBe(200)
    expect((await t.call(other, 'GET', '/api/me')).body.user).toBeNull()
    expect((await t.call(admin, 'GET', '/api/me')).body.user.must_change_pw).toBe('N')
    expect(await must(1)).toBe('N')
    expect((await t.call(null, 'POST', '/api/login', { email: 'admin@t.co', password: '1234' })).status).toBe(200)
    expect((await put(admin, 1, { password: 'password1' })).status).toBe(200)

    expect((await put(admin, 900, { role: 'ADMIN' })).status).toBe(200)
    expect((await t.call(s2, 'GET', '/api/me')).body.user).toBeNull()
    // 최종관리자도 4자 이상이면 되고 아이디·휴대폰 번호·쉬운 단어도 쓸 수 있다
    for (const password of ['1234', 'nopw1', '01099998888', 'admin1234']) expect([password, (await put(admin, 900, { password })).status]).toEqual([password, 200])
    // 리셋: 최종관리자는 본인을 뺀 모두, 직원은 고객만
    const resetPw = (tk: string, id: number) => t.call(tk, 'POST', `/api/admin/users/${id}/reset-password`)
    expect((await resetPw(admin, 1)).status).toBe(400)
    for (const id of [1, 2, 900, 99999]) expect((await resetPw(staff, id)).status).toBe(404)
    expect((await resetPw(a, 900)).status).toBe(403)
    expect((await resetPw(admin, 900)).status).toBe(200)
    expect((await enter('admin1234')).status).toBe(401)
    const s3 = (await enter('nopw1')).body.token
    expect((await t.call(s3, 'GET', '/api/admin/staff')).status).toBe(200)
    expect((await t.call(s3, 'PUT', '/api/me/password', { password: 'nopw1', new_password: '1234' })).status).toBe(200)
    expect((await t.call(admin, 'PUT', '/api/admin/users/900/status', { status: 'BLOCKED' })).status).toBe(404)
    // 최종관리자 두 명이 동시에 서로를 내려도 한 명은 남는다
    const both = await Promise.all([put(admin, 900, { role: 'STAFF' }), put(s3, 1, { role: 'STAFF' })])
    expect(both.filter((x) => x.status === 200)).toHaveLength(1)
    expect(await t.val(`SELECT count(*) FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'`)).toBe(1)
    await t.db.batch([t.db.prepare(`UPDATE users SET role = 'ADMIN', name = '관리자' WHERE user_id = 1`), t.db.prepare(`UPDATE users SET role = 'CUSTOMER', status = 'BLOCKED' WHERE user_id = 900`)])
    admin = await t.login('admin@t.co')
    await t.db.prepare(`UPDATE user_sessions SET expires_at = '2099-01-01 00:00:00'`).run()
  })
  test('처리하는 사이 역할이나 비밀번호가 바뀌면 409이고 아무것도 지우거나 덮어쓰지 않음', async () => {
    await t.db.prepare(`INSERT OR REPLACE INTO users (user_id, email, password_hash, name, phone, role) SELECT 901, 'race1', password_hash, '경합', '01077776666', 'CUSTOMER' FROM users WHERE user_id = 3`).run()
    const real = t.env.DB, tk = await t.login('race1')
    await t.db.prepare(`INSERT INTO login_attempts VALUES ('keep', 3, '2099-01-01 00:00:00')`).run()
    await t.db.prepare(`INSERT INTO device_tokens (token, user_id) VALUES ('race-token', 901)`).run()
    /** 서버가 저장하기 직전에 다른 요청이 먼저 저장한 상황 */
    const race = async (sql: string, go: () => Promise<{ status: number }>) => {
      t.env.DB = new Proxy(real, { get: (o: any, k) => k === 'batch' ? async (s: any) => { await o.prepare(sql).run(); return o.batch(s) } : o[k].bind(o) })
      try { return (await go()).status } finally { t.env.DB = real }
    }
    const reset = () => t.db.prepare(`UPDATE users SET role = 'CUSTOMER', must_change_pw = 'N', password_hash = (SELECT password_hash FROM users WHERE user_id = 3) WHERE user_id = 901`).run()
    const state = async () => JSON.stringify([await t.db.prepare('SELECT * FROM users WHERE user_id = 901').first(), await t.val('SELECT count(*) FROM user_sessions WHERE user_id = 901'), await t.val('SELECT count(*) FROM device_tokens WHERE user_id = 901'), await t.val('SELECT count(*) FROM audit_logs')])
    const promote = `UPDATE users SET role = 'STAFF' WHERE user_id = 901`
    await t.db.prepare(promote).run(); const promoted = await state(); await reset()
    for (const [m, p, body] of [['PUT', '/status', { status: 'BLOCKED' }], ['POST', '/reset-password', undefined], ['PUT', '', { password: 'abcd1234' }]] as const) {
      expect([p, await race(promote, () => t.call(staff, m, `/api/admin/users/901${p}`, body))]).toEqual([p, 409])
      expect(await state()).toBe(promoted)
      await reset()
    }
    // 처리하는 사이 요청한 직원의 권한이 없어짐
    const before = await state()
    expect(await race(`UPDATE users SET role = 'CUSTOMER' WHERE user_id = 2`, () => t.call(staff, 'POST', '/api/admin/users/901/reset-password'))).toBe(409)
    await t.db.prepare(`UPDATE users SET role = 'STAFF' WHERE user_id = 2`).run()
    expect(await state()).toBe(before)
    // 본인이 바꾸는 사이: 최종관리자로 승격 / 관리자가 비밀번호 교체 / 변경 요구
    for (const sql of [`UPDATE users SET role = 'ADMIN' WHERE user_id = 901`, `UPDATE users SET password_hash = 'NO_LOGIN' WHERE user_id = 901`, `UPDATE users SET must_change_pw = 'Y' WHERE user_id = 901`]) {
      await t.db.prepare(sql).run(); const want = await state(); await reset()
      expect([sql, await race(sql, () => t.call(tk, 'PUT', '/api/me/password', { password: 'password1', new_password: 'weakpass' }))]).toEqual([sql, 409])
      expect(await state()).toBe(want)
      await reset()
    }
    expect((await t.call(tk, 'PUT', '/api/me/password', { password: 'password1', new_password: 'weakpass' })).status).toBe(200) // 경합이 없으면 정상
    await t.db.prepare(`DELETE FROM login_attempts WHERE key_hash = 'keep'`).run()
  })
  test('비밀번호 변경·리셋·이용정지 때 푸시 토큰 삭제', async () => {
    const tk = (await t.call(null, 'POST', '/api/signup', { email: 'push@t.co', password: 'abcd1234', name: '푸시', phone: '01012341234', ...AGREE })).body.token
    const id = await t.val(`SELECT user_id FROM users WHERE email = 'push@t.co'`)
    const n = () => t.val('SELECT count(*) FROM device_tokens')
    const reg = () => t.db.prepare(`INSERT INTO device_tokens (token, user_id) VALUES ('d1', ?), ('d2', 3)`).bind(id).run()
    const reset = () => t.db.prepare('DELETE FROM device_tokens').run()
    await reg()
    expect((await t.call(tk, 'PUT', '/api/me/password', { password: 'abcd1234', new_password: 'abcd12345' })).status).toBe(200)
    expect(await n()).toBe(1)
    await reset(); await reg()
    expect((await t.call(staff, 'POST', `/api/admin/users/${id}/reset-password`)).status).toBe(200)
    expect(await n()).toBe(1)
    await reset(); await reg()
    await t.call(staff, 'PUT', `/api/admin/users/${id}/status`, { status: 'ACTIVE' })
    expect(await n()).toBe(2)
    await t.call(staff, 'PUT', `/api/admin/users/${id}/status`, { status: 'BLOCKED' })
    expect(await n()).toBe(1)
    await reset()
  })
  test('이용정지하면 로그인이 바로 풀림', async () => {
    const tk = await t.login('b@t.co')
    await t.call(staff, 'PUT', '/api/admin/users/4/status', { status: 'BLOCKED' })
    expect((await t.call(tk, 'GET', '/api/my/orders')).status).toBe(401)
    expect((await t.call(null, 'POST', '/api/login', { email: 'b@t.co', password: 'password1' })).status).toBe(403)
    await t.call(staff, 'PUT', '/api/admin/users/4/status', { status: 'ACTIVE' })
    b = await t.login('b@t.co')
    await t.db.prepare(`UPDATE user_sessions SET expires_at = '2099-01-01 00:00:00'`).run()
  })
})

describe('회의실 예약', () => {
  test('같은 시간 동시 신청은 1건만 성공', async () => {
    const r = await Promise.all([book(a), book(b), book(a, { start_hour: 11 }), book(b, { start_hour: 9 }), book(b)])
    const ok = r.filter((x) => x.status === 201).length
    expect(ok).toBeGreaterThanOrEqual(1)
    expect(r.every((x) => [201, 409].includes(x.status))).toBe(true)
    expect(await t.val('SELECT count(*) FROM orders')).toBe(ok) // 실패한 신청은 주문도 남지 않음
    expect(await t.val('SELECT count(*) FROM (SELECT 1 FROM slot_locks GROUP BY space_id, slot_start HAVING count(*) > 1)')).toBe(0)
  })
  test('이어지는 시간은 가능, 자정까지 가능, 자정 넘김·지난 시간·먼 날짜는 거부', async () => {
    expect((await book(a)).status).toBe(201)
    expect((await book(b, { start_hour: 12 })).status).toBe(201)
    expect((await book(b, { start_hour: 22, hours: 2 })).status).toBe(201)
    expect((await book(b, { start_hour: 23, hours: 2 })).status).toBe(400)
    expect((await book(b, { date: '2027-01-05', start_hour: 8 })).status).toBe(400)
    expect((await book(b, { date: '2027-01-05', start_hour: 9 })).status).toBe(201)
    expect((await book(b, { date: '2027-06-01' })).status).toBe(400)
    expect((await book(b, { space_id: 3 })).status).toBe(404)
  })
  test('요금은 서버가 계산하고 할인은 기간 안에만', async () => {
    const r1 = await book(a, { amount: 1 })
    expect(await order(r1.body.order_id)).toMatchObject({ list_amount: 6000, amount: 6000, promo_id: null })
    expect((await t.call(admin, 'POST', '/api/admin/promotions', { name: '오픈', discount_rate: 20, start_date: '2027-01-05', end_date: '2027-01-06' })).status).toBe(200)
    expect((await t.call(admin, 'POST', '/api/admin/promotions', { name: '겹침', discount_rate: 10, start_date: '2027-01-06' })).status).toBe(409)
    expect(await order((await book(a, { space_id: 2 })).body.order_id)).toMatchObject({ list_amount: 6000, discount_amount: 1200, amount: 4800 })
    expect(await order((await book(a, { space_id: 2, price_type: 'DAY', start_hour: 13 })).body.order_id)).toMatchObject({ amount: 24000 })
    expect(await order((await pass(a)).body.order_id)).toMatchObject({ amount: 480000 })
    expect(await order((await pass(a, { product_id: 2, start_date: '2027-03-01' })).body.order_id)).toMatchObject({ amount: 4800000 })
    setNow('2027-01-07 08:00:00')
    expect(await order((await book(b, { date: '2027-01-08' })).body.order_id)).toMatchObject({ amount: 6000 })
  })
  test('0원 신청이 생기지 않도록 100% 할인과 0원 요금은 거부', async () => {
    expect((await t.call(admin, 'POST', '/api/admin/promotions', { name: '무료', discount_rate: 100, start_date: '2027-01-05' })).status).toBe(400)
    expect((await t.call(admin, 'POST', '/api/admin/products', { grade_id: 1, name: '무료', months: 2, price: 0 })).status).toBe(400)
    const room = { branch_id: 1, space_type: 'ROOM', name: '무료', capacity: 1, hourly_price: 1000, day_price: 1000, sort_no: 0 }
    for (const o of [{ hourly_price: 0 }, { day_price: 0 }]) expect((await t.call(admin, 'POST', '/api/admin/spaces', { ...room, ...o })).status).toBe(400)
  })
  test('회의실 목록은 예약할 수 있는 시작 시각을 알려 준다', async () => {
    const free = async () => (await t.call(null, 'GET', '/api/rooms?date=2027-01-07')).body.list.find((r: any) => r.space_id === 1).free
    expect(await free()).toEqual(Array.from({ length: 24 }, (_, h) => h))
    const r = await book(a, { start_hour: 10, hours: 2 })
    expect(r.status).toBe(201)
    await t.call(admin, 'PUT', '/api/admin/settings', { OPEN_TIME: '09:00', CLOSE_TIME: '13:00' })
    expect(await free()).toEqual([9, 12])
    // 목록과 상세가 같은 답을 준다
    const h = (await t.call(null, 'GET', '/api/rooms/1?date=2027-01-07')).body.hours
    expect(h.filter((x: any) => x.state === 'FREE').map((x: any) => x.hour)).toEqual(await free())
  })
  test('고객은 1일권만, 직원은 시간제도 예약', async () => {
    t.env.HOURLY_BOOKING = undefined
    try {
      const day = (o = {}) => book(a, { price_type: 'DAY', hours: undefined, ...o })
      const start = async (date: string) => {
        const list = (await t.call(null, 'GET', `/api/rooms?date=${date}`)).body.list.map((r: any) => r.day_start), one = (await t.call(null, 'GET', `/api/rooms/1?date=${date}`)).body
        expect(one.room.day_start).toBe(list[0])
        return list
      }
      const r = await book(a)
      expect([r.status, r.body.message]).toEqual([400, '회의실은 하루 단위로만 예약할 수 있습니다.'])
      expect((await book(staff, { user_id: 3, space_id: 2 })).status).toBe(201)
      // 오늘은 다음 정시, 다른 날은 운영 시작부터. 일부라도 예약이 있으면 그날은 팔지 않는다
      expect([await start('2027-01-05'), await start('2027-01-07')]).toEqual([[9, 9], [0, null]])
      const id = (await day({ start_hour: 0 })).body.order_id
      expect(await order(id)).toMatchObject({ amount: 30000 })
      expect(await t.val('SELECT count(*) FROM slot_locks WHERE space_id = 1')).toBe(24)
      expect([await start('2027-01-07'), (await day({ start_hour: 0 })).status]).toEqual([[null, null], 409])
      // 운영시간이 짧아 시간제 합계가 1일권보다 싸도 다른 날은 예약할 수 있다
      await t.call(admin, 'PUT', '/api/admin/settings', { OPEN_TIME: '09:00', CLOSE_TIME: '18:00' })
      expect([await start('2027-01-05'), await start('2027-01-08')]).toEqual([[null, null], [9, 9]])
      expect((await day({ date: '2027-01-08', start_hour: 9 })).status).toBe(201)
      // 오늘은 15시부터 신청을 받지 않는다
      await t.call(admin, 'PUT', '/api/admin/settings', { OPEN_TIME: '00:00', CLOSE_TIME: '24:00' })
      setNow('2027-01-05 13:30:00'); expect(await start('2027-01-05')).toEqual([14, 14])
      setNow('2027-01-05 14:00:00'); expect(await start('2027-01-05')).toEqual([null, null])
      // 시작까지 30분이 안 남으면 그다음 정시로 넘긴다. 화면을 연 뒤 시작이 바뀌었으면 새 시각을 알려 주고 다시 신청하게 한다
      setNow('2027-01-05 10:58:00'); expect(await start('2027-01-05')).toEqual([12, 12])
      const old = await day({ date: '2027-01-05', start_hour: 11 })
      expect([old.status, old.body.message]).toEqual([409, '이용 시작 시각이 12:00으로 바뀌었습니다. 확인하고 다시 신청해 주세요.'])
      expect(await order((await day({ date: '2027-01-05', start_hour: 12 })).body.order_id)).toMatchObject({ due_at: '2027-01-05 11:58:00' })
      // 자정 직전에 내일을 신청해도 입금할 시간이 남는다
      setNow('2027-01-05 23:58:00'); expect(await start('2027-01-06')).toEqual([1, 1])
      setNow('2027-01-05 13:31:00'); expect((await day({ space_id: 2, date: '2027-01-05', start_hour: 14 })).body.message).toBe('오늘 1일권 신청이 끝났습니다. 다른 날짜를 선택해 주세요.')
      setNow('2027-01-05 14:00:00')
      const late = await day({ date: '2027-01-05', start_hour: 15 })
      expect([late.status, late.body.message]).toEqual([400, '오늘 1일권 신청이 끝났습니다. 다른 날짜를 선택해 주세요.'])
    } finally { t.env.HOURLY_BOOKING = 'Y' }
  })
  test('오시는 길: 지점 이름과 주소는 최종관리자만 수정', async () => {
    const put = (tk: string, o = {}) => t.call(tk, 'PUT', '/api/admin/branches/1', { name: '1호점', address: '서울시 어딘가 1', ...o })
    expect((await put(staff)).status).toBe(403)
    expect((await put(admin)).status).toBe(200)
    expect((await t.call(null, 'GET', '/api/home')).body.branches).toEqual([{ branch_id: 1, name: '1호점', address: '서울시 어딘가 1' }])
    expect((await put(admin, { address: '' })).status).toBe(200)
    expect((await t.call(null, 'GET', '/api/home')).body.branches).toEqual([{ branch_id: 1, name: '1호점', address: null }])
    expect((await t.call(admin, 'PUT', '/api/admin/branches/99', { name: 'x' })).status).toBe(404)
  })
  test('1일권은 14시 시작까지, 자정까지 잠금', async () => {
    const h = (await t.call(null, 'GET', '/api/rooms/1?date=2027-01-07')).body.hours
    expect(h[14].day_ok).toBe(true)
    expect(h[15].day_ok).toBe(false)
    expect((await book(a, { price_type: 'DAY', start_hour: 15 })).status).toBe(400)
    const r = await book(a, { price_type: 'DAY', start_hour: 14 })
    expect(await order(r.body.order_id)).toMatchObject({ amount: 30000 })
    expect(await t.val('SELECT count(*) FROM slot_locks')).toBe(10)
    expect((await book(b, { start_hour: 23, hours: 1 })).status).toBe(409)
    expect((await book(b, { start_hour: 13, hours: 1 })).status).toBe(201)
  })
  test('1일권 비교는 운영 종료시간까지로 계산', async () => {
    await t.call(admin, 'PUT', '/api/admin/settings', { CLOSE_TIME: '22:00' })
    const h = (await t.call(null, 'GET', '/api/rooms/1?date=2027-01-07')).body.hours
    expect([h[12].day_ok, h[13].day_ok, h[22].day_ok]).toEqual([true, false, false]) // 13시부터는 9시간 27,000원
    expect((await book(a, { price_type: 'DAY', start_hour: 13 })).status).toBe(400)
    expect((await book(a, { price_type: 'DAY', start_hour: 12 })).status).toBe(201)
  })
  test('운영시간과 휴무', async () => {
    await t.call(admin, 'PUT', '/api/admin/settings', { OPEN_TIME: '09:00', CLOSE_TIME: '22:00' })
    expect((await book(a, { start_hour: 8 })).status).toBe(409)
    expect((await book(a, { start_hour: 21 })).status).toBe(409)
    expect((await book(a, { price_type: 'DAY', start_hour: 12 })).status).toBe(201)
    expect((await t.call(staff, 'POST', '/api/admin/closures', { space_id: 2, start_at: '2027-01-07 12:30:00', end_at: '2027-01-07 13:00:00' })).status).toBe(201)
    expect((await book(a, { space_id: 2, start_hour: 11 })).status).toBe(409)
    expect((await book(a, { space_id: 2, price_type: 'DAY', start_hour: 11 })).status).toBe(409)
    expect((await book(a, { space_id: 2, start_hour: 10 })).status).toBe(201)
  })
  test('동시에 요청해도 미확정 신청은 5건까지이고 자리도 그만큼만 잠김', async () => {
    const r = await Promise.all([...Array.from({ length: 8 }, (_, i) => book(a, { start_hour: 10 + i, hours: 1 })), pass(a), pass(a, { space_id: 4, product_id: 3 })])
    expect(r.filter((x) => x.status === 201)).toHaveLength(5)
    expect(r.filter((x) => x.status === 409)).toHaveLength(5)
    expect(await t.val('SELECT count(*) FROM orders')).toBe(5)
    expect(await t.val('SELECT (SELECT count(*) FROM bookings) + (SELECT count(*) FROM passes)')).toBe(5)
    expect(await t.val('SELECT count(DISTINCT booking_id) FROM slot_locks')).toBe(await t.val('SELECT count(*) FROM bookings'))
    expect(await t.val('SELECT count(DISTINCT pass_id) FROM pass_locks')).toBe(await t.val('SELECT count(*) FROM passes'))
  })
  test('미확정 신청은 5건까지, 직원 대리 예약은 제한 없음', async () => {
    for (let h = 10; h < 15; h++) expect((await book(a, { start_hour: h, hours: 1 })).status).toBe(201)
    expect((await book(a, { start_hour: 15, hours: 1 })).status).toBe(409)
    expect((await book(staff, { start_hour: 15, hours: 1 })).status).toBe(400)
    expect((await book(staff, { start_hour: 15, hours: 1, user_id: 3 })).status).toBe(201)
    expect(await t.val('SELECT count(*) FROM orders WHERE user_id = 3')).toBe(6)
  })
})

describe('입금과 자동취소', () => {
  test('1시간이 지나면 자동취소되고 자리가 풀림', async () => {
    const id = (await book(a)).body.order_id
    expect((await order(id)).due_at).toBe('2027-01-05 09:30:00')
    setNow('2027-01-05 09:29:59'); await cron()
    expect((await order(id)).status).toBe('PENDING')
    setNow('2027-01-05 09:30:00')
    expect((await t.call(a, 'POST', `/api/my/orders/${id}/claim`)).status).toBe(409)
    await cron(); await cron()
    expect((await order(id)).status).toBe('EXPIRED')
    expect(await t.val('SELECT cancel_reason FROM bookings')).toBe('EXPIRED')
    expect(await t.val(`SELECT count(*) FROM notifications WHERE noti_type = 'EXPIRED'`)).toBe(1)
    expect((await book(b)).status).toBe(201)
  })
  test('이용 시작이 1시간 안쪽이면 시작 시각이 기한', async () => {
    const id = (await book(a, { date: '2027-01-05', start_hour: 9 })).body.order_id
    expect((await order(id)).due_at).toBe('2027-01-05 09:00:00')
  })
  test('입금했어요를 누르면 자동취소되지 않고 직원이 확인하면 확정', async () => {
    const id = (await book(a)).body.order_id
    expect((await t.call(b, 'POST', `/api/my/orders/${id}/claim`)).status).toBe(404)
    expect((await t.call(a, 'POST', `/api/my/orders/${id}/claim`)).status).toBe(200)
    expect(await t.val(`SELECT count(*) FROM notifications WHERE noti_type = 'DEPOSIT_CLAIMED'`)).toBeGreaterThanOrEqual(2)
    setNow('2027-01-06 08:00:00'); await cron()
    expect((await order(id)).status).toBe('CLAIMED')
    expect((await t.call(a, 'POST', `/api/admin/orders/${id}/confirm`)).status).toBe(403)
    const r = await Promise.all([t.call(staff, 'POST', `/api/admin/orders/${id}/confirm`), t.call(admin, 'POST', `/api/admin/orders/${id}/confirm`)])
    expect(r.map((x) => x.status).sort()).toEqual([200, 409])
    expect(await t.val('SELECT status FROM bookings')).toBe('CONFIRMED')
    expect(await t.val(`SELECT count(*) FROM audit_logs WHERE action = '입금확인'`)).toBe(1)
    expect(await t.val(`SELECT count(*) FROM notifications WHERE noti_type = 'CONFIRMED'`)).toBe(1)
  })
  test('대시보드는 가장 오래된 입금 확인 요청을 알려 주고, 예약 목록은 붙임표 있는 번호로도 찾음', async () => {
    const sum = async () => (await t.call(staff, 'GET', '/api/admin/dashboard')).body.summary
    expect(await sum()).toMatchObject({ claimed: 0, claimed_oldest: null, refund_oldest: null })
    for (const h of [10, 14]) {
      const id = (await book(a, { start_hour: h, hours: 1 })).body.order_id
      await t.call(a, 'POST', `/api/my/orders/${id}/claim`)
      setNow('2027-01-05 09:10:00')
    }
    expect(await sum()).toMatchObject({ claimed: 2, claimed_oldest: '2027-01-05 08:30:00' })
    const found = async (q: string) => (await t.call(staff, 'GET', `/api/admin/orders?q=${encodeURIComponent(q)}`)).body.total
    expect([await found('01000000000'), await found('010-0000-0000'), await found('010-9999-0000')]).toEqual([2, 2, 0])
  })
  test('하루 넘게 확인하지 않은 입금 요청은 매일 9시에 직원에게 한 번 알리고 취소하지 않음', async () => {
    const claim = async (o = {}) => { const id = (await book(a, o)).body.order_id; await t.call(a, 'POST', `/api/my/orders/${id}/claim`); return id as number }
    const id = await claim() // 1/5 08:30
    setNow('2027-01-05 10:00:00'); const late = await claim({ start_hour: 14 })
    // 앞 테스트에서 등록한 직원도 받는다
    const crew = (await t.db.prepare(`SELECT user_id FROM users WHERE role IN ('STAFF','ADMIN') AND status = 'ACTIVE'`).all<any>()).results.map((x) => x.user_id).sort()
    const noti = async () => (await t.db.prepare(`SELECT user_id, body FROM notifications WHERE noti_type = 'CLAIM_WAIT' ORDER BY noti_id`).all<any>()).results
    setNow('2027-01-06 08:55:00'); await cron(); expect(await noti()).toHaveLength(0)
    setNow('2027-01-06 09:00:00'); await cron(); await cron()
    setNow('2027-01-06 15:00:00'); await cron() // 낮에 하루가 지난 신청은 다음 날 아침에
    expect((await noti()).map((x) => x.user_id).sort()).toEqual(crew)
    expect((await noti())[0].body).toContain('1건')
    setNow('2027-01-07 09:00:00'); await cron()
    expect(await noti()).toHaveLength(crew.length * 2)
    expect((await noti()).at(-1).body).toContain('2건')
    for (const x of [id, late]) expect((await order(x)).status).toBe('CLAIMED')
    for (const x of [id, late]) await t.call(staff, 'POST', `/api/admin/orders/${x}/confirm`)
    setNow('2027-01-08 09:00:00'); await cron(); expect(await noti()).toHaveLength(crew.length * 2)
  })
  test('시작 전 알림은 확정 예약에 한 번만', async () => {
    const id = (await book(a, { date: '2027-01-05', start_hour: 12 })).body.order_id
    await t.call(staff, 'POST', `/api/admin/orders/${id}/confirm`)
    await cron()
    expect(await t.val(`SELECT count(*) FROM notifications WHERE noti_type = 'START_SOON'`)).toBe(0)
    setNow('2027-01-05 11:00:00'); await cron(); await cron()
    expect(await t.val(`SELECT count(*) FROM notifications WHERE noti_type = 'START_SOON'`)).toBe(1)
  })
})

describe('취소와 환불', () => {
  const paid = async () => {
    const id = (await book(a)).body.order_id // 1/7 10시 시작
    await t.call(staff, 'POST', `/api/admin/orders/${id}/confirm`)
    return id as number
  }
  const cancel = (id: number, body: object) => t.call(a, 'POST', `/api/my/orders/${id}/cancel`, body)

  test('입금 전 취소는 환불 없이 바로', async () => {
    const id = (await book(a)).body.order_id
    expect((await cancel(id, { expect_refund: false })).status).toBe(200)
    expect((await order(id)).status).toBe('CANCELLED')
    expect(await t.val('SELECT count(*) FROM slot_locks')).toBe(0)
    expect((await cancel(id, { expect_refund: false })).status).toBe(409)
  })
  test('정확히 24시간 전까지 전액 환불, 계좌는 암호화', async () => {
    const id = await paid()
    setNow('2027-01-06 10:00:00')
    expect((await cancel(id, { expect_refund: true })).status).toBe(400)
    expect((await cancel(id, { expect_refund: true, ...ACC })).status).toBe(200)
    expect((await order(id)).status).toBe('REFUND_WAIT')
    expect(await t.val('SELECT amount FROM refunds')).toBe(6000)
    expect(await t.val('SELECT account_enc FROM refunds')).not.toContain('123456789')
    const rid = await t.val('SELECT refund_id FROM refunds')
    expect((await t.call(staff, 'GET', `/api/admin/refunds/${rid}/account`)).body).toMatchObject({ bank_name: '국민', account_no: '123456789', holder_name: '홍길동' })
    expect((await t.call(staff, 'POST', `/api/admin/refunds/${rid}/void`)).status).toBe(409)
    const seen = { account_version: await version(rid) }
    expect((await t.call(staff, 'POST', `/api/admin/refunds/${rid}/done`, seen)).status).toBe(200)
    expect((await t.call(staff, 'POST', `/api/admin/refunds/${rid}/done`, seen)).status).toBe(409)
    expect((await order(id)).status).toBe('REFUNDED')
    expect((await t.call(staff, 'GET', '/api/admin/dashboard')).body.summary).toMatchObject({ sales: 6000, refunds: 6000, refund_wait: 0 })
  })
  test('24시간이 안 남으면 환불 없음, 이용 시작 후에는 취소 불가', async () => {
    const id = await paid()
    setNow('2027-01-06 10:00:01')
    expect((await cancel(id, { expect_refund: true, ...ACC })).status).toBe(409)
    setNow('2027-01-07 10:00:00')
    expect((await cancel(id, { expect_refund: false })).status).toBe(409)
    setNow('2027-01-07 09:00:00')
    expect((await cancel(id, { expect_refund: false })).status).toBe(200)
    expect((await order(id)).status).toBe('PAID') // 매출로 남음
    expect(await t.val('SELECT count(*) FROM refunds')).toBe(0)
  })
  test('입금했어요 뒤 취소는 환불대기, 입금이 없었으면 종료', async () => {
    const id = (await book(a)).body.order_id
    await t.call(a, 'POST', `/api/my/orders/${id}/claim`)
    expect((await cancel(id, { expect_refund: true, ...ACC })).status).toBe(200)
    const rid = await t.val('SELECT refund_id FROM refunds')
    expect((await t.call(staff, 'POST', `/api/admin/refunds/${rid}/void`)).status).toBe(200)
    expect((await order(id)).status).toBe('CANCELLED')
  })
  test('입금했어요 상태도 24시간 이내는 환불 없고, 이용 시작 후에는 취소 불가', async () => {
    const claimed = async (tk: string, o = {}) => {
      const id = (await book(tk, o)).body.order_id as number
      await t.call(tk, 'POST', `/api/my/orders/${id}/claim`)
      return id
    }
    const used = await claimed(a), late = await claimed(a, { start_hour: 14 }), none = await claimed(a, { start_hour: 16 })
    setNow('2027-01-07 10:00:00')
    expect((await cancel(used, { expect_refund: true, ...ACC })).status).toBe(409)
    expect((await cancel(used, { expect_refund: false })).status).toBe(409)
    expect((await cancel(late, { expect_refund: true, ...ACC })).status).toBe(409)
    expect((await cancel(late, { expect_refund: false })).status).toBe(200)
    expect((await cancel(none, { expect_refund: false })).status).toBe(200)
    expect(await t.val('SELECT count(*) FROM refunds')).toBe(0)
    expect(await t.val('SELECT count(*) FROM slot_locks')).toBe(2)
    // 직원이 입금 여부를 기록. 예약은 취소된 그대로
    expect((await order(late)).status).toBe('CLAIMED')
    expect((await t.call(staff, 'POST', `/api/admin/orders/${late}/confirm`)).status).toBe(200)
    expect((await order(late)).status).toBe('PAID')
    expect(await t.val(`SELECT status FROM bookings WHERE order_id = ${late}`)).toBe('CANCELLED')
    expect((await t.call(staff, 'POST', `/api/admin/orders/${none}/no-deposit`)).status).toBe(200)
    expect((await order(none)).status).toBe('CANCELLED')
    expect((await t.call(staff, 'POST', `/api/admin/orders/${used}/no-deposit`)).status).toBe(409)
    expect((await t.call(staff, 'POST', `/api/admin/orders/${used}/confirm`)).status).toBe(200)
  })
  test('직원 취소 뒤 고객이 환불계좌 입력, 자동취소 뒤 입금된 건 환불 등록', async () => {
    const id = await paid()
    expect((await t.call(staff, 'POST', `/api/admin/orders/${id}/cancel`, { refund_amount: 99999 })).status).toBe(400)
    expect((await t.call(staff, 'POST', `/api/admin/orders/${id}/cancel`, { refund_amount: 6000 })).status).toBe(200)
    const rid = await t.val('SELECT refund_id FROM refunds')
    expect((await t.call(staff, 'POST', `/api/admin/refunds/${rid}/done`, {})).status).toBe(409)
    expect((await t.call(b, 'PUT', `/api/my/orders/${id}/refund-account`, ACC)).status).toBe(404)
    expect((await t.call(a, 'PUT', `/api/my/orders/${id}/refund-account`, ACC)).status).toBe(200)

    const id2 = (await book(b)).body.order_id
    setNow('2027-01-05 10:00:00'); await cron()
    expect((await t.call(staff, 'POST', `/api/admin/orders/${id2}/refund`, { refund_amount: 6000 })).status).toBe(200)
    expect((await order(id2)).status).toBe('REFUND_WAIT')
  })
})

describe('월 이용권', () => {
  test('기간 겹침 차단, 등급이 다른 상품 거부, 동시 신청 1건', async () => {
    const r = await Promise.all([pass(a), pass(b)])
    expect(r.map((x) => x.status).sort()).toEqual([201, 409])
    expect(await t.val('SELECT end_date FROM passes')).toBe('2027-02-09')
    expect(await t.val('SELECT count(*) FROM pass_locks')).toBe(31)
    expect((await pass(b, { start_date: '2027-02-09' })).status).toBe(409)
    expect((await pass(b, { start_date: '2027-02-10', product_id: 2 })).status).toBe(201)
    expect(await t.val('SELECT count(*) FROM pass_locks')).toBe(31 + 365)
    expect((await pass(b, { space_id: 4 })).status).toBe(404)
    const seats = (await t.call(null, 'GET', '/api/seats?start=2027-01-10&months=1')).body.list
    expect(seats.map((s: any) => [s.space_id, s.taken])).toEqual([[3, 1], [4, 0]])
  })
  test('입금했어요 상태의 이용권은 시작 전까지만 고객이 취소', async () => {
    const id = (await pass(a)).body.order_id
    await t.call(a, 'POST', `/api/my/orders/${id}/claim`)
    setNow('2027-01-10 00:00:00')
    expect((await t.call(a, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: true, ...ACC })).status).toBe(409)
    setNow('2027-01-09 23:00:00')
    expect((await t.call(a, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: true, ...ACC })).status).toBe(200)
  })
  test('확정된 이용권은 고객이 취소할 수 없고 직원이 일부 환불 가능', async () => {
    const id = (await pass(a)).body.order_id
    await t.call(staff, 'POST', `/api/admin/orders/${id}/confirm`)
    expect(await t.val('SELECT status FROM passes')).toBe('ACTIVE')
    expect((await t.call(a, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: true, ...ACC })).status).toBe(409)
    expect((await t.call(staff, 'POST', `/api/admin/orders/${id}/cancel`, { refund_amount: 300000 })).status).toBe(200)
    expect(await t.val('SELECT amount FROM refunds')).toBe(300000)
    expect((await pass(b)).status).toBe(201)
  })
  test('만료 7일 전 알림은 9시 이후 한 번', async () => {
    const id = (await pass(a, { start_date: '2027-01-05' })).body.order_id // 2/4 종료
    await t.call(staff, 'POST', `/api/admin/orders/${id}/confirm`)
    const n = () => t.val(`SELECT count(*) FROM notifications WHERE noti_type = 'PASS_ENDING'`)
    setNow('2027-01-27 10:00:00'); await cron(); expect(await n()).toBe(0)
    setNow('2027-01-28 08:59:00'); await cron(); expect(await n()).toBe(0)
    setNow('2027-01-28 09:00:00'); await cron(); await cron(); expect(await n()).toBe(1)
  })
})

describe('하루 이용권', () => {
  let pid = 0
  const day = (tk: string, o = {}) => pass(tk, { product_id: pid, start_date: '2027-01-07', ...o })
  const seats = async (q: string) => (await t.call(null, 'GET', `/api/seats?${q}`)).body
  const detail = async (id: number, tk = a) => (await t.call(tk, 'GET', `/api/my/orders/${id}`)).body
  beforeEach(async () => {
    await t.db.prepare(`DELETE FROM pass_products WHERE unit = 'DAY'`).run()
    expect((await t.call(admin, 'POST', '/api/admin/products', DAY_PRODUCT)).status).toBe(200)
    pid = (await t.val(`SELECT product_id FROM pass_products WHERE unit = 'DAY'`)) as number
  })
  afterAll(async () => { await t.db.batch(['pass_locks', 'refunds', 'passes', 'orders'].map((x) => t.db.prepare(`DELETE FROM ${x}`))); await t.db.prepare(`DELETE FROM pass_products WHERE unit = 'DAY'`).run() })

  test('요금 등록: 하루와 1개월을 함께 팔고, 겹치는 요금과 단위 변경은 거부', async () => {
    expect((await t.call(admin, 'POST', '/api/admin/products', DAY_PRODUCT)).status).toBe(409)
    expect((await t.call(admin, 'PUT', `/api/admin/products/${pid}`, { ...DAY_PRODUCT, unit: 'MONTH', months: 2 })).status).toBe(400)
    expect((await t.call(admin, 'PUT', `/api/admin/products/${pid}`, { ...DAY_PRODUCT, price: 25000 })).status).toBe(200)
    expect((await t.call(admin, 'PUT', '/api/admin/products/1', { grade_id: 1, name: '일반석 1개월', months: 1, price: 600000 })).status).toBe(200) // 단위 없이 보내던 화면
    expect((await t.call(admin, 'POST', '/api/admin/products', { ...DAY_PRODUCT, unit: 'WEEK' })).status).toBe(400)
    const p = (await t.call(null, 'GET', '/api/prices')).body
    expect(p.terms).toEqual([1, 12])
    expect(p.rooms[0]).toMatchObject({ name: '회의실A', day: { amount: 30000 } })
    expect(p.grades.map((g: any) => [g.name, g.capacity, g.day?.amount ?? null, g.months.map((m: any) => [m.months, m.price.amount])])).toEqual([
      ['일반석', 1, 25000, [[1, 600000], [12, 6000000]]], ['개인실', 2, null, [[1, 1000000]]],
    ])
  })
  test('하루만 잠그고 월 이용권과 겹치지 않음. 같은 날 동시 신청은 1건만', async () => {
    const r = await Promise.all([day(a), day(b), day(a)])
    expect(r.map((x) => x.status).sort()).toEqual([201, 409, 409])
    const id = r.find((x) => x.status === 201)!.body.order_id
    expect(await order(id)).toMatchObject({ amount: 20000, due_at: '2027-01-05 09:30:00' })
    expect(await t.val('SELECT count(*) FROM pass_locks')).toBe(1)
    expect((await pass(b, { start_date: '2027-01-06' })).status).toBe(409)
    expect((await pass(b, { start_date: '2027-01-08' })).status).toBe(201)
    expect((await day(a, { start_date: '2027-01-20' })).status).toBe(409)
    expect((await day(a, { space_id: 4 })).status).toBe(404) // 하루 요금이 없는 등급
    const d = await seats('start=2027-01-07&unit=DAY')
    expect([d.unit, d.units, d.end, d.day_start, d.list.map((s: any) => [s.space_id, s.price.amount, s.taken])]).toEqual(['DAY', ['DAY', 'MONTH'], '2027-01-07', 0, [[3, 20000, 1]]])
    const m = await seats('start=2027-04-01')
    expect([m.unit, m.end, m.terms, m.list.map((s: any) => s.price.amount)]).toEqual(['MONTH', '2027-04-30', [1, 12], [600000, 1000000]])
  })
  test('당일은 다음 정시부터: 입금기한은 시작 시각까지, 운영이 끝나면 거부', async () => {
    setNow('2027-01-05 10:20:00')
    const id = (await day(a, { start_date: '2027-01-05' })).body.order_id
    expect((await order(id)).due_at).toBe('2027-01-05 11:00:00')
    expect((await seats('unit=DAY')).day_start).toBe(11)
    await t.db.prepare(`UPDATE orders SET claimed_at = created_at WHERE order_id = ?`).bind(id).run()
    setNow('2027-01-05 11:00:00'); await cron()
    expect(await t.val('SELECT count(*) FROM pass_locks')).toBe(0)
    await t.call(admin, 'PUT', '/api/admin/settings', { OPEN_TIME: '09:00', CLOSE_TIME: '18:00' })
    setNow('2027-01-05 17:00:00')
    const late = await day(a, { start_date: '2027-01-05' })
    expect([late.status, late.body.message, (await seats('unit=DAY')).day_start]).toEqual([400, '오늘 하루 이용권 신청이 끝났습니다. 다른 날짜를 선택해 주세요.', null])
    expect((await seats('unit=DAY&start=2027-01-06')).day_start).toBe(9)
  })
  test('시작까지 30분이 안 남으면 그다음 정시부터 시작하고, 화면에 보인 시작 시각과 다르면 거부', async () => {
    setNow('2027-01-05 10:58:00')
    expect((await seats('unit=DAY')).day_start).toBe(12)
    const r = await day(a, { start_date: '2027-01-05', start_hour: 11 })
    expect([r.status, r.body.message]).toEqual([409, '이용 시작 시각이 12:00으로 바뀌었습니다. 확인하고 다시 신청해 주세요.'])
    const id = (await day(a, { start_date: '2027-01-05', start_hour: 12 })).body.order_id
    expect((await order(id)).due_at).toBe('2027-01-05 11:58:00')
    // 신청할 때 정해진 시작 시각까지는 고객이 취소할 수 있다
    await t.call(staff, 'POST', `/api/admin/orders/${id}/confirm`)
    setNow('2027-01-05 11:59:00'); expect((await detail(id)).cancel).toMatchObject({ can: true, refund: false })
    setNow('2027-01-05 12:00:00'); expect((await detail(id)).cancel.can).toBe(false)
  })
  test('직원 확인을 기다리는 입금이 있으면 이용 시작 시각까지 자동취소하지 않음', async () => {
    await t.call(admin, 'PUT', '/api/admin/settings', { OPEN_TIME: '09:00', CLOSE_TIME: '24:00' })
    setNow('2027-01-06 20:00:00'); const next = (await day(a)).body.order_id
    setNow('2027-01-07 05:00:00') // 09시 운영 시작 전
    await t.db.prepare(`INSERT INTO bank_devices (name, token_hash, token_tail, created_by) SELECT '시험', 'x', 'x', user_id FROM users WHERE role = 'ADMIN' LIMIT 1`).run()
    const held = async (id: number, key: string) => t.db.prepare(`INSERT INTO bank_deposits (device_id, dedup_key, package_name, posted_at, direction, amount, depositor_name, match_status, suggest_order_id)
      SELECT device_id, ?2, 'test', orders.created_at, 'IN', 20000, '홍길', 'SUGGEST', order_id FROM orders, bank_devices WHERE order_id = ?1`).bind(id, key).run()
    await held(next, 'k1')
    await cron(); expect((await order(next)).status).toBe('PENDING')
    setNow('2027-01-07 08:59:00'); await cron(); expect((await order(next)).status).toBe('PENDING')
    setNow('2027-01-07 09:00:00'); await cron(); expect((await order(next)).status).toBe('EXPIRED')
    // 오늘 신청은 신청할 때 정해진 시작 시각(12시)까지. 기한은 11:35
    setNow('2027-01-07 10:35:00'); const now1 = (await day(a)).body.order_id; await held(now1, 'k2')
    setNow('2027-01-07 11:40:00'); await cron(); expect((await order(now1)).status).toBe('PENDING')
    setNow('2027-01-07 12:00:00'); await cron(); expect((await order(now1)).status).toBe('EXPIRED')
    // 확인할 입금이 없으면 기한에 바로 취소
    const none = (await day(a)).body.order_id
    setNow('2027-01-07 13:00:00'); await cron(); expect((await order(none)).status).toBe('EXPIRED')
    await t.db.batch(['bank_deposits', 'bank_devices'].map((x) => t.db.prepare(`DELETE FROM ${x}`)))
  })
  test('취소는 회의실처럼 운영 시작 24시간 전까지 전액 환불, 시작 뒤에는 불가', async () => {
    await t.call(admin, 'PUT', '/api/admin/settings', { OPEN_TIME: '09:00', CLOSE_TIME: '24:00' })
    const id = (await day(a)).body.order_id
    expect((await detail(id)).order.unit).toBe('DAY')
    expect((await t.call(staff, 'POST', `/api/admin/orders/${id}/confirm`)).status).toBe(200)
    expect(await t.val(`SELECT body FROM notifications WHERE noti_type = 'CONFIRMED'`)).toBe('좌석1 2027-01-07 하루 이용이 확정되었습니다.')
    setNow('2027-01-06 09:00:00'); expect((await detail(id)).cancel).toMatchObject({ can: true, refund: true })
    expect((await t.call(staff, 'GET', `/api/admin/orders/${id}`)).body.refund_default).toBe(true)
    setNow('2027-01-06 09:01:00'); expect((await detail(id)).cancel).toMatchObject({ can: true, refund: false })
    expect((await t.call(staff, 'GET', `/api/admin/orders/${id}`)).body.refund_default).toBe(false)
    setNow('2027-01-07 09:00:00'); expect((await detail(id)).cancel.can).toBe(false)
    setNow('2027-01-06 08:00:00')
    expect((await t.call(a, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: true, ...ACC })).status).toBe(200)
    expect(await order(id)).toMatchObject({ status: 'REFUND_WAIT' })
    expect(await t.val('SELECT count(*) FROM pass_locks')).toBe(0)
    // 월 이용권은 지금처럼 고객이 취소할 수 없다
    const m = (await pass(a)).body.order_id
    await t.call(staff, 'POST', `/api/admin/orders/${m}/confirm`)
    expect((await detail(m)).cancel).toMatchObject({ can: false, note: '이용권 중도 해지는 직원에게 문의해 주세요.' })
  })
  test('관리 화면: 목록·달력·대시보드에서 월 이용권과 구분하고 만료 알림은 보내지 않음', async () => {
    const id = (await day(a)).body.order_id, m = (await pass(b, { space_id: 4, product_id: 3, start_date: '2027-01-05' })).body.order_id
    for (const x of [id, m]) await t.call(staff, 'POST', `/api/admin/orders/${x}/confirm`)
    const ids = async (q: string) => (await t.call(staff, 'GET', `/api/admin/passes?${q}`)).body.list.map((o: any) => o.order_id).sort()
    expect([await ids('state=ACTIVE'), await ids('state=ACTIVE&unit=DAY'), await ids('state=ACTIVE&unit=MONTH'), await ids('state=ENDING')]).toEqual([[id, m].sort(), [id], [m], []])
    const cal = (await t.call(staff, 'GET', '/api/admin/calendar?from=2027-01-01&to=2027-01-31')).body
    expect([cal.bookings.length, cal.day_passes.map((o: any) => [o.order_id, o.start_at, o.space_name])]).toEqual([0, [[id, '2027-01-07', '좌석1']]])
    setNow('2027-01-07 09:30:00'); await cron()
    expect(await t.val(`SELECT count(*) FROM notifications WHERE noti_type = 'PASS_ENDING'`)).toBe(0)
    const dash = (await t.call(staff, 'GET', '/api/admin/dashboard')).body
    expect([dash.summary.today_bookings, dash.summary.active_passes, dash.today_list.map((o: any) => o.order_id)]).toEqual([1, 1, [id]])
  })
})

describe('문의 접수', () => {
  const Q = { kind: 'FRANCHISE', name: '김문의', phone: '010-1111-2222', email: 'Ask@T.co', region: '부산', title: '가맹 문의', content: '비용이 궁금합니다', agree: true }
  const ask = (o = {}) => t.call(null, 'POST', '/api/inquiries', { ...Q, ...o })
  const list = async (q = '') => (await t.call(staff, 'GET', `/api/admin/inquiries?${q}`)).body
  test('로그인 없이 접수하고 직원에게 알림. 동의와 필수 항목을 확인', async () => {
    for (const o of [{ agree: false }, { agree: 'true' }, { kind: 'X' }, { name: ' ' }, { phone: '1' }, { email: '' }, { content: 'x'.repeat(2001) }, { kind: 'BOOKING' }, { kind: 'BOOKING', hope_date: '2027-01-04' }]) expect((await ask(o)).status).toBe(400)
    expect(await t.val('SELECT count(*) FROM inquiries')).toBe(0)
    expect(await ask()).toMatchObject({ status: 201, body: { ok: true } })
    expect((await ask({ kind: 'BOOKING', email: undefined, title: undefined, content: undefined, region: undefined, hope_date: '2027-01-05' })).status).toBe(201)
    const l = (await list()).list
    expect(l[1]).toMatchObject({ kind: 'FRANCHISE', phone: '01011112222', email: 'ask@t.co', region: '부산', status: 'NEW', agreed_at: START, hope_date: null })
    expect(l[0]).toMatchObject({ kind: 'BOOKING', email: null, hope_date: '2027-01-05' })
    const n = (await t.db.prepare(`SELECT body FROM notifications WHERE noti_type = 'INQUIRY'`).all<any>()).results
    expect(n.length).toBe(await t.val(`SELECT count(*) FROM users WHERE role IN ('STAFF','ADMIN') AND status = 'ACTIVE'`)) // 잇달아 온 두 번째 문의는 따로 알리지 않는다
    expect(n.some((x) => /김문의|1111/.test(x.body))).toBe(false)
  })
  test('처리 전 문의가 이어지면 직원 알림은 10분에 한 번. 문의는 모두 저장', async () => {
    const crew = (await t.val(`SELECT count(*) FROM users WHERE role IN ('STAFF','ADMIN') AND status = 'ACTIVE'`)) as number
    const sent = async () => ((await t.val(`SELECT count(*) FROM notifications WHERE noti_type = 'INQUIRY'`)) as number) / crew
    await ask(); setNow('2027-01-05 08:39:59'); await ask(); expect(await sent()).toBe(1)
    setNow('2027-01-05 08:40:00'); await ask(); expect(await sent()).toBe(2)
    // 온 문의를 모두 처리했으면 기다리지 않고 바로 알린다
    await t.db.prepare(`UPDATE inquiries SET status = 'DONE'`).run()
    setNow('2027-01-05 08:41:00'); await ask(); expect([await sent(), await t.val('SELECT count(*) FROM inquiries')]).toEqual([3, 4])
  })
  test('한 곳에서 15분에 5건까지', async () => {
    const r = []; for (let i = 0; i < 6; i++) r.push(await ask())
    expect(r.map((x) => x.status)).toEqual([201, 201, 201, 201, 201, 429])
    expect(r[5].body.message).toBe('문의 접수가 너무 많습니다. 최대 15분 뒤에 다시 시도해 주세요.')
  })
  test('직원이 찾아서 처리. 고객은 볼 수 없고, 1년이 지나면 지움', async () => {
    await ask(); await ask({ kind: 'ETC', name: '박기타' })
    expect((await t.call(a, 'GET', '/api/admin/inquiries')).status).toBe(403)
    expect([(await list('kind=ETC')).total, (await list('q=010-1111')).total, (await list(`q=${encodeURIComponent('박기')}`)).total, (await list('status=DONE')).total]).toEqual([1, 2, 1, 0])
    const id = (await list('kind=ETC')).list[0].inquiry_id, put = (o: object) => t.call(staff, 'PUT', `/api/admin/inquiries/${id}`, { old_status: 'NEW', old_handled_at: null, ...o })
    expect([(await put({ status: 'X' })).status, (await put({ status: 'DONE', memo: '전화로 안내함' })).status]).toEqual([400, 200])
    expect((await list('status=DONE')).list[0]).toMatchObject({ memo: '전화로 안내함', handler: '직원', handled_at: START })
    expect((await t.call(staff, 'GET', '/api/admin/dashboard')).body.summary).toMatchObject({ inquiries: 1, inquiry_oldest: START })
    expect(await t.val(`SELECT detail FROM audit_logs WHERE action = '문의처리'`)).toBe('접수 → 완료')
    // 두 직원이 함께 열었으면 늦게 저장한 쪽을 막는다. 메모만 연달아 고친 경우도 같다
    const again = await put({ status: 'NEW', memo: '늦게 저장' })
    expect([again.status, again.body.message]).toEqual([409, '다른 직원이 먼저 저장했습니다. 창을 닫고 다시 열어 확인해 주세요.'])
    const seen = { status: 'DONE', old_status: 'DONE', old_handled_at: START }
    setNow('2027-01-05 08:31:00')
    expect([(await put({ ...seen, memo: '메모 1' })).status, (await put({ ...seen, memo: '메모 2' })).status, (await put({ ...seen, old_handled_at: undefined })).status]).toEqual([200, 409, 400])
    expect((await list('status=DONE')).list[0]).toMatchObject({ status: 'DONE', memo: '메모 1' })
    setNow('2028-01-05 08:29:00'); await cron(); expect(await t.val('SELECT count(*) FROM inquiries')).toBe(2)
    setNow('2028-01-05 08:30:00'); await cron(); expect(await t.val('SELECT count(*) FROM inquiries')).toBe(0)
  })
})

describe('회원 탈퇴', () => {
  const PW = 'abcd1234', LEFT_AT = '2027-01-05 09:00:00'
  let n = 0
  /** 새 고객. 이름, 이메일, 휴대폰은 다른 데이터와 겹치지 않는 값 */
  const join = async () => {
    const k = ++n, u = { email: `leave${k}@t.co`, name: `탈퇴예정${k}`, phone: `0107777${String(k).padStart(4, '0')}` }
    const tk = (await t.call(null, 'POST', '/api/signup', { ...u, password: PW, ...AGREE })).body.token as string
    return { ...u, tk, id: (await t.val(`SELECT user_id FROM users WHERE email = '${u.email}'`)) as number }
  }
  const leave = (tk: string | null, password: unknown = PW) => t.call(tk, 'POST', '/api/me/withdraw', { password })
  const adminLeave = (tk: string, id: number, o = {}) => t.call(tk, 'PUT', `/api/admin/users/${id}`, { status: 'LEFT', ...o })
  const row = (id: number) => t.db.prepare('SELECT * FROM users WHERE user_id = ?').bind(id).first<any>()
  const kept = (id: number) => t.db.prepare('SELECT * FROM withdrawn_users WHERE user_id = ?').bind(id).first<any>()
  const confirm = (id: number) => t.call(staff, 'POST', `/api/admin/orders/${id}/confirm`)
  /** 보관 테이블을 뺀 모든 테이블에서 글자를 찾는다 */
  const found = async (...words: string[]) => {
    const names = (await t.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%' AND name <> 'withdrawn_users'`).all<{ name: string }>()).results
    const hit: string[] = []
    for (const { name } of names) {
      const text = JSON.stringify((await t.db.prepare(`SELECT * FROM ${name}`).all()).results)
      for (const w of words) if (text.includes(w)) hit.push(`${name}: ${w}`)
    }
    return hit
  }

  test('본인 확인: 로그인, 비밀번호, 고객만, 시도 횟수', async () => {
    const u = await join()
    expect((await leave(null)).status).toBe(401)
    expect((await leave(staff, 'password1')).status).toBe(403)
    expect((await leave(admin, 'password1')).status).toBe(403)
    for (const pw of [undefined, '', 1]) expect([pw, (await t.call(u.tk, 'POST', '/api/me/withdraw', { password: pw })).status]).toEqual([pw, 400])
    for (let i = 0; i < 10; i++) expect((await leave(u.tk, 'wrong')).status).toBe(400)
    expect((await leave(u.tk)).status).toBe(429)
    expect(await row(u.id)).toMatchObject({ ...{ email: u.email, name: u.name }, status: 'ACTIVE' })
  })

  test('끝나지 않은 건이 있으면 이유를 알리고 막음. 끝나면 가능', async () => {
    const u = await join(), msg = async () => { const r = await leave(u.tk); return [r.status, r.body.message] }
    const no = (why: string) => [409, `아직 끝나지 않은 건이 있어 탈퇴할 수 없습니다. ${why}`]
    const id = (await book(u.tk)).body.order_id, two = (await pass(u.tk)).body.order_id
    expect(await msg()).toEqual(no('입금 전인 신청 2건'))
    await t.call(u.tk, 'POST', `/api/my/orders/${id}/claim`)
    expect(await msg()).toEqual(no('입금 전인 신청 1건, 입금 확인을 기다리는 신청 1건'))
    await confirm(id); await confirm(two)
    expect(await msg()).toEqual(no('이용이 끝나지 않은 예약 1건, 이용이 끝나지 않은 이용권 1건'))
    expect((await adminLeave(staff, u.id)).body.message).toBe(no('이용이 끝나지 않은 예약 1건, 이용이 끝나지 않은 이용권 1건')[1])
    // 환불 대기
    expect((await t.call(u.tk, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: true, ...ACC })).status).toBe(200)
    expect(await msg()).toEqual(no('환불이 끝나지 않은 건 1건, 이용이 끝나지 않은 이용권 1건'))
    const rid = await t.val('SELECT refund_id FROM refunds')
    expect((await t.call(staff, 'POST', `/api/admin/refunds/${rid}/done`, { account_version: await version(rid) })).status).toBe(200)
    expect(await msg()).toEqual(no('이용이 끝나지 않은 이용권 1건'))
    expect([(await row(u.id)).status, await kept(u.id)]).toEqual(['ACTIVE', null])
    // 이용권 마지막 날(2/9)까지는 막고 다음 날부터 가능
    await t.db.prepare(`UPDATE user_sessions SET expires_at = '2099-01-01 00:00:00'`).run()
    setNow('2027-02-09 23:59:59'); expect((await msg())[0]).toBe(409)
    setNow('2027-02-10 00:00:00'); expect((await msg())[0]).toBe(200)
  })

  test('입금기한이 지난 신청은 자동취소로 보고, 이용 중인 예약은 끝난 뒤에 가능', async () => {
    const u = await join()
    await book(u.tk)
    setNow('2027-01-05 09:30:00') // 5분 작업이 돌기 전
    expect((await leave(u.tk)).status).toBe(200)
    const w = await join(), id = (await book(w.tk)).body.order_id
    await confirm(id)
    setNow('2027-01-07 11:59:59'); expect((await leave(w.tk)).status).toBe(409)
    setNow('2027-01-07 12:00:00'); expect((await leave(w.tk)).status).toBe(200)
  })

  test('주문이 있으면 보관 테이블로 옮기고 다른 곳에서는 모두 지움. 같은 이메일로 다시 가입', async () => {
    const u = await join(), id = (await book(u.tk, { depositor_name: '입금자김' })).body.order_id, mine = (await book(a, { start_hour: 14 })).body.order_id
    await t.call(u.tk, 'POST', `/api/my/orders/${id}/claim`)
    expect(await found(u.name)).toEqual([`users: ${u.name}`]) // 직원 알림에도 이름을 넣지 않는다
    await t.call(staff, 'POST', `/api/admin/orders/${id}/cancel`, { refund_amount: 0 })
    await t.db.batch([
      t.db.prepare(`INSERT INTO device_tokens (token, user_id) VALUES ('leave-token', ?), ('keep-token', 3)`).bind(u.id),
      t.db.prepare(`INSERT INTO notifications (user_id, noti_type, title, body) VALUES (3, 'X', '남는 알림', '')`),
      t.db.prepare(`INSERT INTO bank_devices (device_id, name, token_hash, token_tail, created_by) VALUES (77, '폰', 'h77', 't', 1)`),
      t.db.prepare(`INSERT INTO bank_deposits (device_id, dedup_key, package_name, posted_at, direction, amount, depositor_name, match_status, order_id, handled_by, handled_at) VALUES (77, 'k77', 'p', '${START}', 'IN', 6000, '입금자김', 'MANUAL', ${id}, 2, '${START}')`),
    ])
    await t.call(null, 'POST', '/api/login', { email: u.email, password: 'wrong' })
    expect(await t.val('SELECT count(*) FROM login_attempts')).toBeGreaterThan(0)
    const second = (await t.call(null, 'POST', '/api/login', { email: u.email, password: PW })).body.token
    const before = { ...(await order(id)), depositor_name: '탈퇴회원' }

    setNow(LEFT_AT)
    expect(await leave(u.tk)).toMatchObject({ status: 200, body: { ok: true } })
    expect(await kept(u.id)).toEqual({ user_id: u.id, email: u.email, name: u.name, phone: u.phone, depositors: `{"${id}":"입금자김"}`, left_at: LEFT_AT, delete_at: '2032-01-05 09:00:00' })
    expect(await row(u.id)).toMatchObject({ email: `left#${u.id}`, name: '탈퇴회원', phone: '0', password_hash: '', status: 'LEFT', updated_at: LEFT_AT })
    expect(await found(u.email, u.name, u.phone, '입금자김', 'leave-token')).toEqual([])
    expect(await order(id)).toEqual(before) // 상품, 금액, 날짜는 그대로
    expect(await t.val(`SELECT count(*) FROM user_sessions WHERE user_id = ${u.id}`)).toBe(0)
    expect(await t.val(`SELECT count(*) FROM notifications WHERE user_id = ${u.id}`)).toBe(0)
    expect(await t.val('SELECT count(*) FROM login_attempts')).toBe(0)
    expect((await t.db.prepare(`SELECT user_id, target_id, detail FROM audit_logs WHERE action = '회원탈퇴'`).first())).toEqual({ user_id: u.id, target_id: String(u.id), detail: '본인 신청' })
    // 다른 회원의 것은 그대로
    expect([(await order(mine)).depositor_name, await t.val('SELECT token FROM device_tokens'), await t.val(`SELECT count(*) FROM notifications WHERE user_id = 3 AND title = '남는 알림'`), (await t.call(a, 'GET', '/api/me')).body.user.name]).toEqual(['홍길동', 'keep-token', 1, '고객A'])

    // 이전 로그인과 비밀번호는 쓸 수 없고, 같은 이메일로 가입하면 새 회원
    for (const tk of [u.tk, second]) expect((await t.call(tk, 'GET', '/api/me')).body.user).toBeNull()
    for (const email of [u.email, `left#${u.id}`]) for (const password of [PW, '']) expect((await t.call(null, 'POST', '/api/login', { email, password })).status).toBe(401)
    const again = await t.call(null, 'POST', '/api/signup', { email: u.email, password: PW, name: u.name, phone: u.phone, ...AGREE })
    expect(again.status).toBe(201)
    expect((await t.call(again.body.token, 'GET', '/api/my/orders')).body.list).toEqual([])
    expect((await leave(again.body.token)).status).toBe(200) // 다시 탈퇴해도 앞의 보관 정보와 섞이지 않는다
    expect((await kept(u.id)).email).toBe(u.email)
    await t.db.batch(['bank_deposits', 'bank_devices', 'device_tokens'].map((x) => t.db.prepare(`DELETE FROM ${x}`)))
  })

  test('주문이 없으면 보관하지 않고 바로 지움. 웹은 로그인 쿠키도 지움', async () => {
    const u = await join(), { app } = await import('../server/index.ts')
    const send = (path: string, body: object, cookie = '') => app.request(`https://x${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'x-client': 'web', cookie } }, t.env)
    const cookie = (await send('/api/login', { email: u.email, password: PW })).headers.get('set-cookie')!.split(';')[0]
    const r = await send('/api/me/withdraw', { password: PW }, cookie)
    expect([r.status, r.headers.get('set-cookie')]).toEqual([200, expect.stringMatching(/^cosr_session=;.*Max-Age=0/)])
    expect(await kept(u.id)).toBeNull()
    expect(await found(u.email, u.name, u.phone)).toEqual([])
  })

  test('관리자 탈퇴 처리: 권한, 되돌리기 불가, 기존 탈퇴 회원은 그대로', async () => {
    const u = await join(), id = (await book(u.tk)).body.order_id
    await t.call(u.tk, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: false })
    expect((await adminLeave(a, u.id)).status).toBe(403)
    expect((await adminLeave(staff, 2)).status).toBe(404) // 직원은 고객만
    expect((await adminLeave(admin, 1)).status).toBe(400) // 본인은 불가. 그래서 최종관리자가 항상 남는다
    expect((await adminLeave(staff, u.id, { name: '같이 수정' })).status).toBe(400)
    expect((await row(u.id)).name).toBe(u.name)
    await t.call(staff, 'PUT', `/api/admin/users/${u.id}/status`, { status: 'BLOCKED' }) // 정지된 회원은 로그인할 수 없어 직원이 처리
    expect((await adminLeave(staff, u.id)).status).toBe(200)
    expect([(await kept(u.id)).name, await t.val(`SELECT detail FROM audit_logs WHERE action = '회원탈퇴'`)]).toEqual([u.name, '관리자 처리'])
    for (const [tk, body, want] of [[staff, { status: 'ACTIVE' }, 403], [admin, { status: 'ACTIVE' }, 409], [admin, { name: '되살리기' }, 409], [admin, { password: 'abcd1234' }, 409], [admin, { status: 'LEFT' }, 409]] as const) expect([body, (await t.call(tk, 'PUT', `/api/admin/users/${u.id}`, body)).status]).toEqual([body, want])
    expect((await t.call(admin, 'PUT', `/api/admin/users/${u.id}/status`, { status: 'ACTIVE' })).status).toBe(409)
    expect((await t.call(admin, 'POST', `/api/admin/users/${u.id}/reset-password`)).status).toBe(409)
    expect(await row(u.id)).toMatchObject({ status: 'LEFT', password_hash: '' })
    // 고객 목록의 검색에는 나오지 않는다
    for (const q of [u.email, u.name, u.phone]) expect((await t.call(admin, 'GET', `/api/admin/users?q=${encodeURIComponent(q)}`)).body.list).toEqual([])
    // 이 기능 전에 상태만 탈퇴로 바꾼 회원은 정보가 그대로 있고 최종관리자가 되돌릴 수 있다
    const old = await join()
    await t.db.prepare(`UPDATE users SET status = 'LEFT' WHERE user_id = ?`).bind(old.id).run()
    await cron()
    expect(await row(old.id)).toMatchObject({ email: old.email, name: old.name, status: 'LEFT' })
    expect((await t.call(admin, 'PUT', `/api/admin/users/${old.id}`, { status: 'ACTIVE' })).status).toBe(200)
  })

  test('직원 탈퇴: 작업 이력이 있으면 보관. 등록 이력에는 아이디를 남기지 않음', async () => {
    const add = async (email: string) => {
      const r = await t.call(admin, 'POST', '/api/admin/staff', { name: '퇴사직원', email, phone: '01088880000' })
      return { id: (await t.val(`SELECT user_id FROM users WHERE email = '${email}'`)) as number, pw: r.body.temp_password as string }
    }
    const s = await add('quitter1'), s2 = await add('quitter2')
    expect((await t.db.prepare(`SELECT target_id FROM audit_logs WHERE action = '직원등록' ORDER BY log_id`).all<any>()).results.map((x) => x.target_id)).toEqual([String(s.id), String(s2.id)])
    const tk = (await t.call(null, 'POST', '/api/login', { email: 'quitter1', password: s.pw })).body.token
    expect((await t.call(tk, 'PUT', '/api/admin/users/3/status', { status: 'ACTIVE' })).status).toBe(200)
    expect((await adminLeave(tk, s2.id)).status).toBe(404)
    expect([(await adminLeave(admin, s.id)).status, (await adminLeave(admin, s2.id)).status]).toEqual([200, 200])
    expect([(await kept(s.id))?.email, await kept(s2.id)]).toEqual(['quitter1', null])
    expect(await found('quitter1', 'quitter2', '퇴사직원', '01088880000')).toEqual([])
    expect((await t.call(tk, 'GET', '/api/admin/users')).status).toBe(401)
  })

  test('보관 정보는 최종관리자만, 볼 때마다 이력. 5년이 지나면 삭제', async () => {
    const u = await join(), id = (await book(u.tk, { depositor_name: '입금자김' })).body.order_id
    await t.call(u.tk, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: false })
    setNow(LEFT_AT); await leave(u.tk)
    const list = (q = '', tk = admin) => t.call(tk, 'GET', `/api/admin/withdrawn?q=${encodeURIComponent(q)}`), view = (tk = admin) => t.call(tk, 'GET', `/api/admin/withdrawn/${u.id}`)
    const logs = async () => (await t.db.prepare(`SELECT user_id, action, target_id, detail FROM audit_logs WHERE target_table = 'withdrawn_users' ORDER BY log_id`).all<any>()).results
    for (const tk of [a, staff]) expect([(await list('', tk)).status, (await view(tk)).status]).toEqual([403, 403])
    const l = (await list()).body
    expect(l.list).toEqual([{ user_id: u.id, left_at: LEFT_AT, delete_at: '2032-01-05 09:00:00', role: 'CUSTOMER', orders: 1 }]) // 목록에는 개인정보가 없다
    expect(await logs()).toEqual([])
    for (const q of [u.name, u.email, `010-${u.phone.slice(3, 7)}-${u.phone.slice(7)}`, '입금자김', String(id), String(u.id)]) expect([q, (await list(q)).body.total]).toEqual([q, 1])
    expect((await list('없는사람')).body.total).toBe(0)
    expect((await logs()).map((x) => [x.action, x.target_id, x.detail])).toEqual(Array(7).fill(['탈퇴회원검색', '-', null]))
    expect((await view()).body).toEqual({ user_id: u.id, email: u.email, name: u.name, phone: u.phone, depositors: [{ order_id: String(id), name: '입금자김' }], left_at: LEFT_AT, delete_at: '2032-01-05 09:00:00' })
    expect((await logs()).at(-1)).toEqual({ user_id: 1, action: '탈퇴회원조회', target_id: String(u.id), detail: null })
    expect((await t.call(admin, 'GET', '/api/admin/withdrawn/3')).status).toBe(404)
    setNow('2032-01-05 08:59:59'); await cron(); expect(await kept(u.id)).not.toBeNull()
    setNow('2032-01-05 09:00:00'); await cron(); expect(await kept(u.id)).toBeNull()
    expect([(await view()).status, (await order(id)).depositor_name, (await row(u.id)).status]).toEqual([404, '탈퇴회원', 'LEFT'])
  })

  test('탈퇴하는 사이 신청이 들어오거나, 신청하는 사이 탈퇴하면 한쪽만 처리', async () => {
    const real = t.env.DB
    /** 마지막 저장(batch) 직전에 다른 요청이 먼저 끝난 상황 */
    const race = async (first: () => Promise<unknown>, go: () => Promise<{ status: number }>) => {
      let done = false
      t.env.DB = new Proxy(real, { get: (o: any, k) => k === 'batch' ? async (s: any) => { if (!done) { done = true; t.env.DB = real; await first() } return o.batch(s) } : o[k].bind(o) })
      try { return (await go()).status } finally { t.env.DB = real }
    }
    const u = await join()
    expect(await race(() => book(u.tk), () => leave(u.tk))).toBe(409)
    expect([(await row(u.id)).name, await kept(u.id), await t.val(`SELECT count(*) FROM user_sessions WHERE user_id = ${u.id}`)]).toEqual([u.name, null, 1])
    const w = await join(), count = () => t.val(`SELECT count(*) FROM orders WHERE user_id = ${w.id}`)
    expect(await race(() => leave(w.tk), () => book(w.tk, { start_hour: 14 }))).toBe(409)
    expect([await count(), await t.val('SELECT count(*) FROM slot_locks')]).toEqual([0, 2]) // 앞의 u가 잡은 2칸뿐
    const x = await join()
    expect(await race(() => leave(x.tk), () => t.call(staff, 'POST', '/api/my/passes', { user_id: x.id, space_id: 3, product_id: 1, start_date: '2027-01-10', depositor_name: 'x' }))).toBe(409)
    expect(await t.val('SELECT count(*) FROM pass_locks')).toBe(0)
    // 비밀번호를 확인한 뒤 관리자가 비밀번호를 바꿨으면 탈퇴하지 않는다
    const y = await join()
    expect(await race(() => t.call(staff, 'POST', `/api/admin/users/${y.id}/reset-password`), () => leave(y.tk))).toBe(409)
    expect((await row(y.id)).status).toBe('ACTIVE')
  })
})

describe('보안 검사 회귀', () => {
  const claimCancel = async (tk: string, o = {}) => {
    const id = (await book(tk, o)).body.order_id
    if (!id) return null
    await t.call(tk, 'POST', `/api/my/orders/${id}/claim`)
    await t.call(tk, 'POST', `/api/my/orders/${id}/cancel`, { expect_refund: true, ...ACC })
    return id as number
  }
  test('S1 입금 확인이 없는 주문은 확인값이 있어야 환불 완료', async () => {
    const id = await claimCancel(a), rid = await t.val('SELECT refund_id FROM refunds')
    const account_version = await version(rid)
    for (const body of [{ account_version }, { account_version, deposit_checked: 'true' }]) expect((await t.call(staff, 'POST', `/api/admin/refunds/${rid}/done`, body)).status).toBe(409)
    expect((await order(id!)).status).toBe('REFUND_WAIT')
    expect((await t.call(staff, 'POST', `/api/admin/refunds/${rid}/done`, { account_version, deposit_checked: true })).status).toBe(200)
    expect(await order(id!)).toMatchObject({ status: 'REFUNDED', confirmed_by: 2 })
    expect(await t.val(`SELECT detail FROM audit_logs WHERE action = '환불완료'`)).toContain('통장 입금 확인함')
    expect((await t.call(staff, 'GET', '/api/admin/dashboard')).body.summary).toMatchObject({ sales: 6000, refunds: 6000 })
  })
  test('S2 직원이 환불계좌를 바꾸면 고객 알림과 가린 변경 이력', async () => {
    await claimCancel(a)
    const rid = await t.val('SELECT refund_id FROM refunds')
    expect((await t.call(staff, 'PUT', `/api/admin/refunds/${rid}/account`, { bank_name: '신한', holder_name: '김', account_no: '9876543210' })).status).toBe(200)
    expect(await t.val(`SELECT detail FROM audit_logs WHERE action = '환불계좌입력'`)).toBe('국민 ****6789 → 신한 ****3210')
    expect(await t.val(`SELECT count(*) FROM notifications WHERE user_id = 3 AND noti_type = 'REFUND_ACCOUNT' AND body LIKE '%****3210%' AND body NOT LIKE '%9876543210%'`)).toBe(1)
  })
  test('고객이 환불계좌를 바꾸면 이력과 알림이 남고, 직원이 본 계좌와 다르면 환불 완료 거부', async () => {
    const id = await claimCancel(a), rid = await t.val('SELECT refund_id FROM refunds')
    const seen = await version(rid)
    expect((await t.call(a, 'PUT', `/api/my/orders/${id}/refund-account`, { bank_name: '신한', holder_name: '김', account_no: '9876543210' })).status).toBe(200)
    expect(await t.db.prepare(`SELECT user_id, detail FROM audit_logs WHERE action = '환불계좌입력'`).first()).toEqual({ user_id: 3, detail: '고객이 변경: 국민 ****6789 → 신한 ****3210' })
    expect(await t.val(`SELECT count(*) FROM notifications WHERE noti_type = 'REFUND_ACCOUNT' AND user_id IN (1, 2, 3) AND body LIKE '%****3210%' AND body NOT LIKE '%9876543210%'`)).toBe(3)
    const done = (o: object) => t.call(staff, 'POST', `/api/admin/refunds/${rid}/done`, { deposit_checked: true, ...o })
    expect([(await done({})).status, (await done({ account_version: seen })).status]).toEqual([409, 409])
    expect((await order(id!)).status).toBe('REFUND_WAIT')
    expect((await done({ account_version: await version(rid) })).status).toBe(200)
  })
  test('S4 푸시 토큰은 계정당 최근 5개', async () => {
    for (let i = 0; i < 8; i++) {
      setNow(`2027-01-05 09:00:0${i}`)
      await t.call(b, 'POST', '/api/my/devices', { token: `k${i}` })
    }
    expect(await t.val(`SELECT group_concat(token) FROM (SELECT token FROM device_tokens WHERE user_id = 4 ORDER BY token)`)).toBe('k3,k4,k5,k6,k7')
    await t.db.prepare('DELETE FROM device_tokens').run()
  })
  test('S5 신청·입금했어요·취소를 반복해도 확인 전 5건에서 멈춤', async () => {
    let made = 0
    for (let i = 0; i < 8; i++) if (await claimCancel(a)) made++
    expect(made).toBe(5)
    expect(await t.val('SELECT count(*) FROM notifications WHERE user_id = 2')).toBe(10)
    await t.call(staff, 'POST', `/api/admin/refunds/${await t.val('SELECT min(refund_id) FROM refunds')}/void`)
    expect((await book(a)).status).toBe(201) // 직원이 처리하면 다시 신청 가능
  })
  test('S5 신청 횟수 제한은 사용자별로 적용', async () => {
    const keys: string[] = []
    t.env.LOGIN_LIMITER = { limit: async ({ key }) => { keys.push(key); return { success: !key.startsWith('order:') } } }
    expect((await book(a)).status).toBe(429)
    expect((await book(staff, { user_id: 3 })).status).toBe(201) // 직원 대리 예약은 제외
    delete t.env.LOGIN_LIMITER
    expect(keys).toEqual(['order:3'])
  })
  test('S6 IPv6는 앞 64비트로 묶음', () => {
    expect(ipKey('2001:db8:1:2:3:4:5:6')).toBe('ip6:2001:db8:1:2')
    expect(ipKey('2001:0DB8:1:2::9')).toBe('ip6:2001:db8:1:2')
    expect(ipKey('2001:db8::1')).toBe('ip6:2001:db8:0:0')
    expect(ipKey('::1')).toBe('ip6:0:0:0:0')
    expect(ipKey('::ffff:1.2.3.4')).toBe('ip:1.2.3.4')
    expect(ipKey('1.2.3.4')).toBe('ip:1.2.3.4')
  })
  test('S7 환불 완료 30일 뒤 계좌번호와 예금주만 삭제', async () => {
    await claimCancel(a)
    const rid = await t.val('SELECT refund_id FROM refunds')
    await t.call(staff, 'POST', `/api/admin/refunds/${rid}/done`, { account_version: await version(rid), deposit_checked: true })
    await claimCancel(b) // 환불 대기로 남는 건
    const get = (st: string) => t.db.prepare('SELECT * FROM refunds WHERE status = ?').bind(st).first<any>()
    const done = await get('DONE'), wait = await get('WAIT')
    const logs = await t.val('SELECT count(*) FROM audit_logs')
    expect([done.account_enc, done.holder_name, wait.account_enc, wait.holder_name]).not.toContain(null)

    setNow('2027-02-04 08:29:59') // 완료 시각(01-05 08:30:00)에서 30일 되기 1초 전
    await cron()
    expect(await get('DONE')).toEqual(done)
    setNow('2027-02-04 08:30:00')
    await cron()
    expect(await get('DONE')).toEqual({ ...done, account_enc: null, holder_name: null })
    setNow('2028-01-01 00:00:00')
    await cron()
    expect(await get('WAIT')).toEqual(wait)
    expect(await t.val('SELECT count(*) FROM audit_logs')).toBe(logs)
    expect((await t.call(staff, 'GET', '/api/admin/refunds?status=DONE')).body.list[0]).toMatchObject({ has_account: 0, refund_amount: done.amount, refund_status: 'DONE' })
    expect((await t.call(staff, 'GET', `/api/admin/refunds/${rid}/account`)).body.account_no).toBeNull()
  })
  test('목록 상태값에 객체 기본 속성 이름이 와도 오류가 나지 않음', async () => {
    for (const p of ['passes', 'bank-deposits']) expect((await t.call(staff, 'GET', `/api/admin/${p}?state=constructor`)).status).toBe(200)
    expect((await t.call(admin, 'PUT', '/api/admin/settings', { constructor: '1' })).status).toBeLessThan(500)
  })
  test('S8 비정상 쪽 번호', async () => {
    for (const p of ['1e999', '-1', 'abc', '1e300']) expect((await t.call(staff, 'GET', `/api/admin/orders?page=${p}`)).status).toBe(200)
  })
})

describe('관리', () => {
  test('사진은 형식을 검사하고, 공간 사진은 최종관리자만', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
    expect((await t.call(staff, 'POST', '/api/admin/files/space', undefined, png)).status).toBe(403)
    expect((await t.call(staff, 'POST', '/api/admin/files/popup', undefined, '<svg onload=alert(1)>')).status).toBe(400)
    const r = await t.call(staff, 'POST', '/api/admin/files/popup', undefined, png)
    expect(r.status).toBe(201)
    const f = await t.call(null, 'GET', `/files/${r.body.path}`)
    expect([f.status, f.headers.get('content-type')]).toEqual([200, 'image/png'])
  })
  test('팝업 링크와 표시 기간', async () => {
    const p = { title: '오픈', start_at: '2027-01-05 00:00:00', end_at: '2027-01-06 00:00:00', sort_no: 1 }
    for (const link_url of ['javascript:alert(1)', '//evil.com', 'http://a.com']) expect((await t.call(staff, 'POST', '/api/admin/popups', { ...p, link_url })).status).toBe(400)
    expect((await t.call(staff, 'POST', '/api/admin/popups', { ...p, link_url: '/rooms' })).status).toBe(200)
    expect((await t.call(null, 'GET', '/api/home')).body.popups).toHaveLength(1)
    setNow('2027-01-06 00:00:00')
    expect((await t.call(null, 'GET', '/api/home')).body.popups).toHaveLength(0)
  })
  test('고객 문의 전화번호: 최종관리자가 넣으면 첫 화면 API에 나오고, 비울 수 있음', async () => {
    const put = (v: unknown, tk = admin) => t.call(tk, 'PUT', '/api/admin/settings', { CONTACT_TEL: v }), shown = async () => (await t.call(null, 'GET', '/api/home')).body.contact_tel
    expect(await shown()).toBe('')
    expect((await put('02-000-0000', staff)).status).toBe(403)
    for (const v of ['02-000', '0'.repeat(21), '-02-000-0000', '02--000-0000', '02 000 0000', '02-000-0000<b>', '전화', 20000000, null]) expect([v, (await put(v)).status]).toEqual([v, 400])
    for (const v of ['02-000-0000', '15000000', '050-0000-0000', '']) expect([v, (await put(v)).status, await shown()]).toEqual([v, 200, v])
  })
  test('네이버 지도 Client ID: 최종관리자만, 영문·숫자만', async () => {
    const put = (v: unknown, tk = admin) => t.call(tk, 'PUT', '/api/admin/settings', { NAVER_MAP_ID: v }), shown = async () => (await t.call(null, 'GET', '/api/home')).body.naver_map_id
    expect(await shown()).toBe('')
    expect((await put('testmapid1', staff)).status).toBe(403)
    for (const v of ['a&callback=x', 'a b', '"><script>', '한글', 'a\n', 'a'.repeat(51), 1, null]) expect([v, (await put(v)).status]).toEqual([v, 400])
    for (const v of ['testMapId1', '']) expect([v, (await put(v)).status, await shown()]).toEqual([v, 200, v])
  })
  test('등급·요금·공간 등록과 조회 화면 API', async () => {
    expect((await t.call(admin, 'POST', '/api/admin/grades', { name: '창가석', sort_no: 2 })).status).toBe(200)
    expect((await t.call(admin, 'POST', '/api/admin/grades', { name: '창가석', sort_no: 2 })).status).toBe(409)
    expect((await t.call(admin, 'POST', '/api/admin/products', { grade_id: 1, name: '중복', months: 1, price: 1 })).status).toBe(409)
    expect((await t.call(admin, 'POST', '/api/admin/spaces', { branch_id: 1, space_type: 'SEAT', name: '창가1', capacity: 1, grade_id: 3, sort_no: 1 })).status).toBe(201)
    expect((await t.call(admin, 'PUT', '/api/admin/settings', { OPEN_TIME: '10:00', CLOSE_TIME: '09:00' })).status).toBe(400)
    await book(a)
    for (const p of ['orders?status=PENDING,CLAIMED&type=BOOKING&from=2027-01-07&to=2027-01-07&q=고객', 'passes?state=ENDING', 'refunds', 'closures', 'users?q=%25', 'notices', 'popups', 'products', 'spaces', 'audit', 'staff', 'calendar?from=2027-01-01&to=2027-01-31']) {
      const r = await t.call(admin, 'GET', `/api/admin/${p}`)
      expect([p, r.status]).toEqual([p, 200])
      if (p.startsWith('orders')) expect(r.body.total).toBe(1)
      if (p.startsWith('users')) expect(r.body.total).toBe(0) // %는 글자로 검색
      if (p.startsWith('calendar')) expect(r.body.bookings).toHaveLength(1)
    }
  })
})
