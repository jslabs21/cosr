import { afterEach, expect, test, vi } from 'vitest'
import { hourAt, isDate, now, passEndDate, today } from '../server/lib/time.ts'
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
