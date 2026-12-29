import type { Context } from 'hono'

export type Role = 'ADMIN' | 'STAFF' | 'CUSTOMER'

export interface User {
  user_id: number
  email: string
  name: string
  phone: string
  role: Role
  must_change_pw: 'Y' | 'N'
}

/** Cloudflare가 넣어 주는 자원과 비밀값 (Spring의 application.yml + DataSource 역할) */
export interface Env {
  DB: D1Database
  FILES: R2Bucket
  LOGIN_LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> }
  /** 공기계 전용 요청 제한 */
  BANK_LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> }
  /** 고객의 시간제 예약. 'Y'일 때만 받는다. 사용자 요청(2026-12-29)으로 끄고 1일권과 월 이용권만 받음 */
  HOURLY_BOOKING?: string
  ACCOUNT_KEY?: string
  FCM_SERVICE_ACCOUNT?: string
}

export type AppEnv = { Bindings: Env; Variables: { user: User; tokenHash: string } }
export type Ctx = Context<AppEnv>

/** 화면에 그대로 보여줄 오류 */
export class ApiError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500, message: string) {
    super(message)
  }
}
