import { ApiError, type Ctx } from '../env.ts'
import { isDate, isDateTime } from './time.ts'

export type Body = Record<string, unknown>

export async function readBody(c: Ctx): Promise<Body> {
  const b = await c.req.json().catch(() => null)
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new ApiError(400, '요청 형식이 올바르지 않습니다.')
  return b as Body
}

export function text(b: Body, key: string, label: string, max = 100): string {
  const v = b[key]
  if (typeof v !== 'string' || !v.trim()) throw new ApiError(400, `${label}을(를) 입력해 주세요.`)
  if (v.trim().length > max) throw new ApiError(400, `${label}은(는) ${max}자까지 입력할 수 있습니다.`)
  return v.trim()
}

export function optText(b: Body, key: string, label: string, max = 1000): string | null {
  const v = b[key]
  return v === undefined || v === null || v === '' ? null : text(b, key, label, max)
}

export function int(b: Body, key: string, label: string, min = 0, max = 1_000_000_000): number {
  const v = b[key]
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new ApiError(400, `${label}은(는) ${min.toLocaleString('ko-KR')} 이상 ${max.toLocaleString('ko-KR')} 이하의 숫자로 입력해 주세요.`)
  }
  return v
}

export function date(b: Body, key: string, label: string): string {
  if (!isDate(b[key])) throw new ApiError(400, `${label} 날짜를 확인해 주세요.`)
  return b[key] as string
}

export function dateTime(b: Body, key: string, label: string): string {
  if (!isDateTime(b[key])) throw new ApiError(400, `${label} 일시를 확인해 주세요.`)
  return b[key] as string
}

export const yn = (b: Body, key: string, def: 'Y' | 'N' = 'Y') => (b[key] === undefined ? def : b[key] === 'Y' ? 'Y' : 'N')

export function idParam(c: Ctx, name = 'id'): number {
  const n = Number(c.req.param(name))
  if (!Number.isSafeInteger(n) || n < 1) throw new ApiError(404, '대상을 찾을 수 없습니다.')
  return n
}

export function password(b: Body, key: string): string {
  const v = b[key]
  if (typeof v !== 'string' || v.length < 8 || v.length > 100) throw new ApiError(400, '비밀번호는 8자 이상 100자 이하로 입력해 주세요.')
  return v
}

/** 최종관리자 비밀번호. 아이디가 추측하기 쉬워 더 엄격하게 확인한다 (scripts/create-admin.mjs에도 같은 규칙) */
export function strongPassword(pw: string, id: string, tel: string) {
  const v = pw.toLowerCase(), name = id.split('@')[0], head = name.length < 4 ? id : name // 'a@b.co'의 a처럼 짧으면 전체로 비교
  if (pw.length < 12) throw new ApiError(400, '최종관리자 비밀번호는 12자 이상이어야 합니다.')
  if (v.includes(head) || v.includes(tel)) throw new ApiError(400, '최종관리자 비밀번호에 아이디나 휴대폰 번호를 넣을 수 없습니다.')
  if (new Set(v).size < 6 || /admin|passw|qwer|asdf|12345|abcd|1q2w|test1|관리자/.test(v)) throw new ApiError(400, '추측하기 쉬운 비밀번호입니다. 다른 비밀번호를 입력해 주세요.')
}

export function email(b: Body): string {
  const v = text(b, 'email', '이메일', 200).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new ApiError(400, '이메일 형식을 확인해 주세요.')
  return v
}

/** 로그인 아이디. users.email에 저장하며 이메일이 아니어도 된다 */
export function loginId(b: Body): string {
  const v = text(b, 'email', '아이디', 200).toLowerCase()
  if (!/^[a-z0-9][a-z0-9._-]{3,49}$/.test(v) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new ApiError(400, '아이디는 영문 소문자·숫자 4자 이상이거나 이메일이어야 합니다.')
  return v
}

/** 정해진 값 중 하나인지 확인 */
export function pick<T extends string>(b: Body, key: string, label: string, list: readonly T[]): T {
  if (!list.includes(b[key] as T)) throw new ApiError(400, `${label} 값을 확인해 주세요.`)
  return b[key] as T
}

export function phone(b: Body): string {
  const v = text(b, 'phone', '휴대폰 번호', 20).replace(/[\s-]/g, '')
  if (!/^\d{9,11}$/.test(v)) throw new ApiError(400, '휴대폰 번호를 확인해 주세요.')
  return v
}
