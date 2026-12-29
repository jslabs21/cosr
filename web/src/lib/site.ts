/** 고객 사이트 메뉴. 상단 메뉴, 휴대폰 메뉴, 안쪽 화면의 서브메뉴(SitePage.vue)가 같이 쓴다. 메인 메뉴를 누르면 첫 서브메뉴로 간다 */
export interface SiteGroup { group: string; items: [path: string, name: string][] }
export const SITE_MENU: SiteGroup[] = [
  { group: '브랜드', items: [['/about', 'About us'], ['/location', '오시는 길']] },
  { group: '소개', items: [['/spaces/open', '오픈룸'], ['/spaces/private', '프라이빗룸']] },
  { group: '이용안내', items: [['/price', '요금안내'], ['/rooms', '일별 예약'], ['/seats', '월별 예약']] },
  { group: '가맹문의', items: [['/franchise', '가맹문의'], ['/franchise/steps', '가맹절차']] },
]
/** 로그인한 고객에게만 보이는 메뉴 */
export const MY_MENU: SiteGroup = { group: '내 이용', items: [['/my/bookings', '내 예약'], ['/my/passes', '내 이용권'], ['/notices', '공지사항']] }

export const inGroup = (g: SiteGroup, path: string) => g.items.some(([to]) => path === to || path.startsWith(`${to}/`))
export const term = (m: number) => (m % 12 === 0 ? `${m / 12}년` : `${m}개월`)
