import { createRouter, createWebHistory, START_LOCATION, type RouteRecordRaw } from 'vue-router'
import { useAuth } from './lib/auth'
import { SITE_NAME } from './lib/company'
import { mapsAsked } from './lib/navermap'
import { attempt } from './lib/ui'

type Need = 'login' | 'staff' | 'admin'
declare module 'vue-router' { interface RouteMeta { need?: Need; title?: string; site?: boolean } }

const r = (path: string, title: string, component: RouteRecordRaw['component'], need?: Need) => ({ path, component, meta: { title, need } }) as RouteRecordRaw

/** 고객 사이트 화면. 직원이 로그인해 있으면 고객 메뉴에 미리보기 표시줄을 더해 보여준다(App.vue) */
const site = (path: string, title: string, component: RouteRecordRaw['component']) => ({ path, component, meta: { title, site: true } }) as RouteRecordRaw

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  routes: [
    site('/', '일별·월별 공간 예약', () => import('./views/Home.vue')),
    site('/about', 'About us', () => import('./views/About.vue')),
    site('/location', '오시는 길', () => import('./views/Location.vue')),
    site('/spaces/open', '오픈룸', () => import('./views/SpaceIntro.vue')),
    site('/spaces/private', '프라이빗룸', () => import('./views/SpaceIntro.vue')),
    site('/price', '요금안내', () => import('./views/PriceTable.vue')),
    site('/rooms', '일별 예약', () => import('./views/Rooms.vue')),
    site('/rooms/:id', '일별 예약', () => import('./views/RoomDetail.vue')),
    site('/seats', '월별 예약', () => import('./views/Seats.vue')),
    site('/franchise', '가맹문의', () => import('./views/Franchise.vue')),
    site('/franchise/steps', '가맹절차', () => import('./views/FranchiseSteps.vue')),
    site('/terms', '서비스이용약관', () => import('./views/Legal.vue')),
    site('/privacy', '개인정보처리방침', () => import('./views/Legal.vue')),
    r('/login', '로그인', () => import('./views/Login.vue')),
    r('/signup', '회원가입', () => import('./views/Signup.vue')),
    r('/me', '내 정보', () => import('./views/Me.vue'), 'login'),
    r('/notifications', '알림', () => import('./views/Notifications.vue'), 'login'),
    r('/notices', '공지사항', () => import('./views/Notices.vue'), 'login'),
    r('/notices/:id', '공지사항', () => import('./views/NoticeDetail.vue'), 'login'),
    r('/my/bookings', '내 예약', () => import('./views/MyOrders.vue'), 'login'),
    r('/my/passes', '내 이용권', () => import('./views/MyOrders.vue'), 'login'),
    r('/orders/:id', '신청 내역', () => import('./views/OrderDetail.vue'), 'login'),
    r('/admin', '대시보드', () => import('./views/admin/Dashboard.vue'), 'staff'),
    r('/admin/orders', '예약 목록', () => import('./views/admin/Orders.vue'), 'staff'),
    r('/admin/calendar', '예약 달력', () => import('./views/admin/Calendar.vue'), 'staff'),
    r('/admin/deposits', '입금 확인', () => import('./views/admin/Deposits.vue'), 'staff'),
    r('/admin/bank-deposits', '입금내역(공기계)', () => import('./views/admin/BankDeposits.vue'), 'staff'),
    r('/admin/refunds', '환불 처리', () => import('./views/admin/Refunds.vue'), 'staff'),
    r('/admin/passes', '좌석 이용권', () => import('./views/admin/Passes.vue'), 'staff'),
    r('/admin/spaces', '공간 관리', () => import('./views/admin/Spaces.vue'), 'staff'),
    r('/admin/closures', '휴무·점검', () => import('./views/admin/Closures.vue'), 'staff'),
    r('/admin/users', '고객 관리', () => import('./views/admin/Users.vue'), 'staff'),
    r('/admin/inquiries', '문의 관리', () => import('./views/admin/Inquiries.vue'), 'staff'),
    r('/admin/notices', '공지 관리', () => import('./views/admin/Notices.vue'), 'staff'),
    r('/admin/popups', '팝업 관리', () => import('./views/admin/Popups.vue'), 'staff'),
    r('/admin/staff', '직원 계정', () => import('./views/admin/Staff.vue'), 'admin'),
    r('/admin/withdrawn', '탈퇴 회원 정보', () => import('./views/admin/Withdrawn.vue'), 'admin'),
    r('/admin/promotions', '할인 관리', () => import('./views/admin/Promotions.vue'), 'admin'),
    r('/admin/settings', '요금·운영 설정', () => import('./views/admin/Settings.vue'), 'admin'),
    r('/admin/bank-devices', '공기계 관리', () => import('./views/admin/BankDevices.vue'), 'admin'),
    r('/admin/audit', '작업 이력', () => import('./views/admin/Audit.vue'), 'admin'),
    r('/admin/guide', '업무 가이드', () => import('./views/admin/Guide.vue'), 'admin'),
    { path: '/:all(.*)*', redirect: '/' },
  ],
})

/** 로그인 뒤 돌아갈 주소. 다른 사이트로 보내는 주소(//evil.com)는 무시 */
export const safeNext = (v: unknown) => (typeof v === 'string' && /^\/(?![/\\])/.test(v) ? v : null)

/** 직원이 고객 화면을 미리 보는 중인지. 탭마다 기억하므로 새 탭이나 다음 접속에서는 관리 화면이 먼저 열린다 */
const PREVIEW = 'cosr-preview'

// 화면 접근 제한은 편의용이고, 실제 권한은 서버가 다시 검사한다
router.beforeEach(async (to, from) => {
  const auth = useAuth()
  // 실패하면 loaded가 false로 남아 다음 이동 때 다시 조회한다
  if (!auth.loaded) await attempt(() => auth.load())
  const u = auth.user
  if (u?.must_change_pw === 'Y' && to.path !== '/me') return '/me'
  if (to.meta.need && !u) return { path: '/login', query: { next: to.fullPath } }
  if (to.meta.need === 'staff' && !auth.isStaff) return '/'
  if (to.meta.need === 'admin' && !auth.isAdmin) return auth.isStaff ? '/admin' : '/'
  if (u && (to.path === '/login' || to.path === '/signup')) return safeNext(to.query.next) ?? (auth.isStaff ? '/admin' : '/')
  if (!auth.isStaff) return
  // 관리 화면의 [고객 사이트]는 /?preview=1로 온다. 새 탭으로 열어도 미리보기로 알아보고, 주소에서는 뺀다
  const asked = to.path === '/' && 'preview' in to.query
  // 직원이 사이트 첫 화면을 새로 열면 관리 화면으로 보낸다. 이 줄을 지우면 고객 화면이 표시줄과 함께 열린다
  if (to.path === '/' && from === START_LOCATION && !asked && !sessionStorage.getItem(PREVIEW)) return '/admin'
  if (to.meta.site) sessionStorage.setItem(PREVIEW, '1')
  else if (to.path.startsWith('/admin')) sessionStorage.removeItem(PREVIEW)
  if (asked) return '/'
})
// 네이버 지도 스크립트가 비밀번호를 입력하는 화면이나 관리 화면에 남지 않도록, 불러온 뒤 다른 화면으로 가면 페이지를 새로 연다
router.afterEach((to, from, failure) => { if (!failure && to.path !== from.path && mapsAsked()) location.reload() })
router.afterEach((to) => { document.title = `${to.meta.title ? `${to.meta.title} | ` : ''}${SITE_NAME}` })
