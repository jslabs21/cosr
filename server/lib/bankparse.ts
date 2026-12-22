/** 은행 알림에서 읽어 낸 내용. trxAt은 'YYYY-MM-DD HH:MM:SS'(한국시간) */
export interface ParsedNoti { direction: 'IN' | 'OUT'; amount: number; name: string | null; trxAt: string | null }
/** 읽지 못하면 null. 추측하지 말 것: 잘못 읽으면 다른 예약이 확정될 수 있다 */
export type BankParser = (raw: string) => ParsedNoti | null

/**
 * 은행 앱(package 이름)별 읽기 규칙. 은행이 정해지면 실제 알림 문구를 받아 여기에 추가한다.
 * 등록되지 않은 앱과 읽지 못한 문구는 UNKNOWN으로 저장만 한다.
 */
export const BANK_PARSERS: Record<string, BankParser> = {}

export function parseNoti(packageName: string, raw: string): ParsedNoti | null {
  const parser = Object.hasOwn(BANK_PARSERS, packageName) ? BANK_PARSERS[packageName] : null
  const p = parser?.(raw) ?? null
  return p && Number.isSafeInteger(p.amount) && p.amount > 0 ? p : null
}
