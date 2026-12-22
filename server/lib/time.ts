// 날짜 공통 함수. Workers 시각은 UTC라서 9시간을 더한 뒤 getUTC*로 읽어 한국시간 문자열을 만든다.
const KST = 9 * 3600_000
const p2 = (n: number) => String(n).padStart(2, '0')

function format(ms: number): string {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ` +
    `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`
}

/** 'YYYY-MM-DD HH:MM:SS' 계산용 숫자. 두 값의 차이를 구할 때만 사용 */
export function toMs(s: string): number {
  const [d, t = '00:00:00'] = s.split(' ')
  const [y, m, day] = d.split('-').map(Number)
  const [h, mi, se] = t.split(':').map(Number)
  return Date.UTC(y, m - 1, day, h, mi, se)
}

export const now = () => format(Date.now() + KST)
export const today = () => now().slice(0, 10)
export const addMinutes = (s: string, n: number) => format(toMs(s) + n * 60_000)
export const addDays = (d: string, n: number) => format(toMs(d) + n * 86400_000).slice(0, 10)

/** 실제로 있는 날짜인지까지 확인 (2027-02-30 거부) */
export function isDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && format(toMs(s)).slice(0, 10) === s
}
export function isDateTime(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) && format(toMs(s)) === s
}

/** 날짜와 시(0~24)로 일시를 만든다. 24시는 다음 날 00:00:00 */
export const hourAt = (date: string, hour: number) => addMinutes(`${date} 00:00:00`, hour * 60)

/**
 * 이용권 종료일. 1/15 시작 1개월 → 2/14.
 * 끝나는 달에 같은 날이 없으면 그 달 말일 (1/31 시작 1개월 → 2/28)
 */
export function passEndDate(start: string, months: number): string {
  const [y, m, d] = start.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate()
  const target = format(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).slice(0, 10)
  return d > lastDay ? target : addDays(target, -1)
}

export function dateRange(start: string, end: string): string[] {
  const out: string[] = []
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d)
  return out
}
