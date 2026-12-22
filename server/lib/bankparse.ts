/** 은행 알림에서 읽어 낸 내용. trxAt은 'YYYY-MM-DD HH:MM:SS'(한국시간) */
export interface ParsedNoti { direction: 'IN' | 'OUT'; amount: number; name: string | null; trxAt: string | null }
/** 읽지 못하면 null. 추측하지 말 것: 잘못 읽으면 다른 예약이 확정될 수 있다 */
export type BankParser = (raw: string) => ParsedNoti | null

/**
 * 알림을 받을 은행 앱(package 이름)과 읽기 규칙. 여기에 없는 앱의 알림은 저장하지 않는다(개인 메시지 보호).
 * 은행이 정해지면 먼저 null로 등록해 문구만 모으고(UNKNOWN으로 저장), 실제 문구를 확인한 뒤 규칙을 넣는다.
 *
 * 규칙을 넣을 때 지킬 것 (넣은 뒤 아키 보안 검사)
 * - 은행 공식 앱만 등록. 문자·메신저 앱은 누구나 가짜 입금 문구를 보낼 수 있어 등록 금지
 * - 정규식은 ^와 $로 문구 전체를 맞춘다. 입금자명은 보내는 사람이 마음대로 정한다
 * - 이름에 "입금 100,000원"을 넣은 문구를 시험에 포함
 */
export const BANK_PARSERS: Record<string, BankParser | null> = {}

export const isBankApp = (packageName: string) => Object.hasOwn(BANK_PARSERS, packageName)

/** 이름 칸에 금액이나 입출금 문구가 있으면 잘못 읽었거나 속이려는 문구일 수 있다 */
const ODD_NAME = /\d\s*원|입금|출금|잔액|[\r\n]/

export function parseNoti(packageName: string, raw: string): ParsedNoti | null {
  const p = (isBankApp(packageName) && BANK_PARSERS[packageName]?.(raw)) || null
  return p && Number.isSafeInteger(p.amount) && p.amount > 0 && !ODD_NAME.test(p.name ?? '') ? p : null
}
