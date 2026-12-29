import { afterEach, expect, test, vi } from 'vitest'
import { hourAt, isDate, now, passEndDate, today } from '../server/lib/time.ts'
import { periodShort, pickDay, tel } from '../web/src/lib/format.ts'
import { setNow } from './helper.ts'

afterEach(() => { vi.useRealTimers() })

test('UTC 서버에서도 한국 날짜', () => {
  setNow('2027-01-05 00:30:00') // UTC로는 1월 4일
  expect(now()).toBe('2027-01-05 00:30:00')
  expect(today()).toBe('2027-01-05')
})
test('24시는 다음 날 0시', () => expect(hourAt('2026-12-31', 24)).toBe('2027-01-01 00:00:00'))
test('없는 날짜 거부', () => {
  expect(isDate('2027-02-29')).toBe(false)
  expect(isDate('2028-02-29')).toBe(true)
})
test.each([
  ['2027-01-15', 1, '2027-02-14'], ['2027-01-01', 1, '2027-01-31'], ['2027-01-31', 1, '2027-02-28'], ['2027-01-30', 1, '2027-02-28'],
  ['2028-01-31', 1, '2028-02-29'], ['2027-02-28', 1, '2027-03-27'], ['2027-12-31', 1, '2028-01-30'], ['2027-01-15', 12, '2028-01-14'], ['2028-02-29', 12, '2029-02-28'],
])('이용권 종료일 %s + %i개월 = %s', (s, m, e) => expect(passEndDate(s, m)).toBe(e))

test('화면 표시: 휴대폰 번호, 올해 예약의 연도 생략, 주소의 날짜', () => {
  setNow('2026-12-30 10:00:00')
  expect(['01012345678', '0212345678', '0311234567', '1588', null].map(tel)).toEqual(['010-1234-5678', '02-1234-5678', '031-123-4567', '1588', '-'])
  const o = { order_type: 'BOOKING', start_at: '2026-12-31 13:00:00', end_at: '2027-01-01 00:00:00' }
  expect(periodShort(o)).toBe('12-31 (목) 13:00~24:00')
  expect(periodShort({ ...o, start_at: '2027-01-02 09:00:00', end_at: '2027-01-02 10:00:00' })).toBe('2027-01-02 (토) 09:00~10:00')
  expect(['2027-01-02', '2026-12-29', '2027-03-30', '2027-03-31', '2027-02-30', 'x', undefined].map(pickDay)).toEqual(['2027-01-02', '2026-12-30', '2027-03-30', '2026-12-30', '2026-12-30', '2026-12-30', '2026-12-30'])
})
