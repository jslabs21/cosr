import { readdirSync, readFileSync } from 'node:fs'
import { vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import type { Env } from '../server/env.ts'
import { app } from '../server/index.ts'
import { hashPassword } from '../server/lib/crypto.ts'

/** wrangler 로컬 엔진의 D1·R2에 DDL을 넣고 API를 호출한다 */
export async function setup() {
  const mf = await getPlatformProxy<Env>({ persist: false }) // 메모리에만 저장
  const db = mf.env.DB
  const ddl = readdirSync('db/migrations').sort().map((f) => readFileSync(`db/migrations/${f}`, 'utf8')).join('\n').replace(/--.*$/gm, '')
  await db.batch(ddl.split(';').map((s) => s.trim()).filter(Boolean).map((s) => db.prepare(s)))
  // 시간제 예약 규칙도 계속 시험한다. 1일권만 받는 실제 설정은 테스트에서 꺼서 확인
  const env: Env = { HOURLY_BOOKING: 'Y', DB: db, FILES: mf.env.FILES, ACCOUNT_KEY: Buffer.alloc(32, 7).toString('base64') }

  const pw = await hashPassword('password1')
  const user = (id: number, mail: string, name: string, role: string) =>
    db.prepare(`INSERT INTO users (user_id, email, password_hash, name, phone, role) VALUES (?, ?, ?, ?, '01000000000', ?)`).bind(id, mail, pw, name, role)
  await db.batch([
    user(1, 'admin@t.co', '관리자', 'ADMIN'), user(2, 'staff@t.co', '직원', 'STAFF'), user(3, 'a@t.co', '고객A', 'CUSTOMER'), user(4, 'b@t.co', '고객B', 'CUSTOMER'),
    db.prepare(`INSERT INTO seat_grades (grade_id, name) VALUES (1, '일반석'), (2, '개인실')`),
    db.prepare(`INSERT INTO spaces (space_id, branch_id, space_type, name, capacity, hourly_price, day_price, grade_id) VALUES
      (1, 1, 'ROOM', '회의실A', 4, 3000, 30000, NULL), (2, 1, 'ROOM', '회의실B', 4, 3000, 30000, NULL), (3, 1, 'SEAT', '좌석1', 1, NULL, NULL, 1), (4, 1, 'SEAT', '개인실1', 2, NULL, NULL, 2)`),
    db.prepare(`INSERT INTO pass_products (product_id, grade_id, name, months, price) VALUES (1, 1, '일반석 1개월', 1, 600000), (2, 1, '일반석 1년', 12, 6000000), (3, 2, '개인실 1개월', 1, 1000000)`),
    db.prepare(`UPDATE settings SET setting_value = '110-1' WHERE setting_key = 'BANK_ACCOUNT'`),
  ])

  const call = async (token: string | null, method: string, path: string, body?: unknown, raw?: BodyInit) => {
    const res = await app.request(`http://x${path}`, {
      method, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      headers: { 'x-client': 'app', 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    }, env)
    const t = await res.text()
    return { status: res.status, body: (res.headers.get('content-type')?.includes('json') ? JSON.parse(t) : t) as any, headers: res.headers }
  }
  const login = async (mail: string) => (await call(null, 'POST', '/api/login', { email: mail, password: 'password1' })).body.token as string
  const val = async (sql: string) => Object.values((await db.prepare(sql).first()) ?? {})[0]
  return { mf, db, env, call, login, val }
}

/** 한국시간으로 현재 시각을 고정 */
export function setNow(kst: string) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(kst.replace(' ', 'T') + '+09:00') })
}
