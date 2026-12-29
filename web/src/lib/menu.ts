/** 관리자 메뉴. 왼쪽 메뉴와 업무 가이드의 화면 링크가 같이 쓴다 */
export interface MenuGroup { group: string; admin?: boolean; items: [path: string, name: string][] }
export const ADMIN_MENU: MenuGroup[] = [
  { group: '예약', items: [['/admin', '대시보드'], ['/admin/deposits', '입금 확인'], ['/admin/bank-deposits', '입금내역(공기계)'], ['/admin/refunds', '환불 처리'], ['/admin/orders', '예약 목록'], ['/admin/calendar', '예약 달력'], ['/admin/passes', '좌석 이용권']] },
  { group: '운영', items: [['/admin/spaces', '공간 관리'], ['/admin/closures', '휴무·점검'], ['/admin/users', '고객 관리'], ['/admin/inquiries', '문의 관리'], ['/admin/notices', '공지 관리'], ['/admin/popups', '팝업 관리']] },
  { group: '최종관리자', admin: true, items: [['/admin/promotions', '할인 관리'], ['/admin/settings', '요금·운영 설정'], ['/admin/bank-devices', '공기계 관리'], ['/admin/staff', '직원 계정'], ['/admin/withdrawn', '탈퇴 회원 정보'], ['/admin/audit', '작업 이력'], ['/admin/guide', '업무 가이드']] },
]
/** '/admin/refunds' → '예약 - 환불 처리' */
export function menuName(path: string): string {
  for (const g of ADMIN_MENU) for (const [to, name] of g.items) if (to === path) return `${g.group} - ${name}`
  return path
}
