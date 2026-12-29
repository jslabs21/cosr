// 서버의 일시는 모두 한국시간 문자열이다. 화면에서도 문자열로 다루고 toISOString은 쓰지 않는다.
const kst = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'medium' })
const p2 = (n: number) => String(n).padStart(2, '0')

export const nowKst = () => kst.format(new Date())
export const todayKst = () => nowKst().slice(0, 10)

const parts = (d: string) => d.slice(0, 10).split('-').map(Number) as [number, number, number]
export function addDays(d: string, n: number): string {
  const [y, m, day] = parts(d)
  const x = new Date(y, m - 1, day + n)
  return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`
}
/** 예약 가능한 마지막 날(오늘부터 90일, 서버의 MAX_AHEAD_DAYS와 같음) */
export const MAX_AHEAD = 90
/** 주소의 날짜. 형식이 다르거나 예약할 수 없는 날이면 오늘 */
export function pickDay(v: unknown): string {
  const day = todayKst()
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v && v >= day && v <= addDays(day, MAX_AHEAD) ? v : day
}
export const weekday = (d: string) => { const [y, m, day] = parts(d); return new Date(y, m - 1, day).getDay() }
export const WEEK = ['일', '월', '화', '수', '목', '금', '토']

export const won = (n: number | null | undefined) => (n === null || n === undefined ? '-' : `${n.toLocaleString('ko-KR')}원`)
export const ymd = (s?: string | null) => (s ? `${s.slice(0, 10)} (${WEEK[weekday(s)]})` : '-')
/** 01012345678 → 010-1234-5678. 저장 값은 숫자 그대로 */
/** 탈퇴한 회원은 번호 자리에 '0'이 들어 있다 */
export const tel = (s?: string | null) => (s && s !== '0' ? s.replace(/^(02|0\d{2})(\d{3,4})(\d{4})$/, '$1-$2-$3') : '-')
export const ymdhm = (s?: string | null) => (s ? s.slice(0, 16) : '-')

export interface OrderLike { order_type: string; start_at: string; end_at: string; price_type?: string | null; unit?: 'DAY' | 'MONTH' | null }
/** 예약은 '2027-01-07 (목) 10:00~12:00', 월 이용권은 '시작일 ~ 종료일', 하루 이용권은 '2027-01-07 (목) 하루' */
export function period(o: OrderLike): string {
  if (o.order_type === 'PASS' && o.unit === 'DAY') return `${ymd(o.start_at)} 하루`
  if (o.order_type === 'PASS') return `${o.start_at} ~ ${o.end_at}`
  const end = o.end_at.slice(11, 16) === '00:00' ? '24:00' : o.end_at.slice(11, 16)
  return `${ymd(o.start_at)} ${o.start_at.slice(11, 16)}~${end}${o.price_type === 'DAY' ? ' 1일권' : ''}`
}

/** 휴대폰 목록용. 올해 예약은 연도를 뺀다: '01-07 (목) 10:00~12:00' */
export const periodShort = (o: OrderLike) => (o.order_type === 'PASS' ? period(o) : period(o).replace(`${todayKst().slice(0, 4)}-`, ''))

/** [글자, 색] */
export function orderState(o: { status: string; res_status: string; order_type?: string }): [string, string] {
  if (o.status === 'PAID' && o.res_status === 'CANCELLED') return ['취소(환불 없음)', 'gray']
  if (o.status === 'CLAIMED' && o.res_status === 'CANCELLED') return ['취소(입금 확인 중)', 'amber']
  const m: Record<string, [string, string]> = {
    PENDING: ['입금 대기', 'amber'], CLAIMED: ['입금 확인 중', 'blue'], PAID: ['확정', 'green'], EXPIRED: ['기한초과 취소', 'gray'],
    CANCELLED: ['취소', 'gray'], REFUND_WAIT: ['환불 대기', 'red'], REFUNDED: ['환불 완료', 'gray'],
  }
  return m[o.status] ?? [o.status, 'gray']
}
