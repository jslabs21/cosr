<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Modal from './components/Modal.vue'
import { useAuth } from './lib/auth'
import { attempt, ui } from './lib/ui'

const auth = useAuth(), route = useRoute(), router = useRouter()
const open = ref(false)
const adminMode = computed(() => auth.isStaff && auth.user?.must_change_pw === 'N')
watch(() => route.fullPath, () => { open.value = false; if (auth.user?.must_change_pw === 'N') void auth.refreshUnread() })

const customerMenu = computed(() => [
  { to: '/rooms', name: '회의실' }, { to: '/seats', name: '월 이용권' },
  ...(auth.user ? [{ to: '/my/bookings', name: '내 예약' }, { to: '/my/passes', name: '내 이용권' }, { to: '/notices', name: '공지' }] : []),
])
const adminMenu = computed(() => [
  { group: '예약', items: [['/admin', '대시보드'], ['/admin/deposits', '입금 확인'], ['/admin/bank-deposits', '입금내역(공기계)'], ['/admin/refunds', '환불 처리'], ['/admin/orders', '예약 목록'], ['/admin/calendar', '예약 달력'], ['/admin/passes', '월 이용권']] },
  { group: '운영', items: [['/admin/spaces', '공간 관리'], ['/admin/closures', '휴무·점검'], ['/admin/users', '고객 관리'], ['/admin/notices', '공지 관리'], ['/admin/popups', '팝업 관리']] },
  ...(auth.isAdmin ? [{ group: '최종관리자', items: [['/admin/promotions', '할인 관리'], ['/admin/settings', '요금·운영 설정'], ['/admin/bank-devices', '공기계 관리'], ['/admin/staff', '직원 계정'], ['/admin/audit', '작업 이력']] }] : []),
])
// 알림 문구를 popover로 띄워야 열려 있는 창(dialog) 위에 보인다
const toastEl = ref<HTMLElement>()
watch(() => ui.toast, (t) => { toastEl.value?.hidePopover(); if (t) toastEl.value?.showPopover() }, { flush: 'post' })
async function logout() { if (await attempt(() => auth.logout())) await router.push('/login') }
</script>

<template>
  <div :class="{ admin: adminMode }">
    <header class="top">
      <button v-if="adminMode" class="burger" :aria-expanded="open" aria-label="메뉴" @click="open = !open">메뉴</button>
      <RouterLink class="brand" :to="adminMode ? '/admin' : '/'">공유오피스</RouterLink>
      <nav v-if="!adminMode" class="cm" aria-label="주 메뉴">
        <RouterLink v-for="m in customerMenu" :key="m.to" :to="m.to">{{ m.name }}</RouterLink>
      </nav>
      <div class="acct">
        <template v-if="auth.user">
          <RouterLink to="/notifications">알림<b v-if="auth.unread" class="n">{{ auth.unread > 99 ? '99+' : auth.unread }}</b></RouterLink>
          <RouterLink to="/me">{{ auth.user.name }}</RouterLink>
          <button class="out" @click="logout">로그아웃</button>
        </template>
        <RouterLink v-else to="/login">로그인</RouterLink>
      </div>
    </header>

    <aside v-if="adminMode" :class="{ open }">
      <nav aria-label="관리 메뉴">
        <template v-for="g in adminMenu" :key="g.group">
          <p>{{ g.group }}</p>
          <RouterLink v-for="[to, name] in g.items" :key="to" :to="to">{{ name }}</RouterLink>
        </template>
      </nav>
    </aside>
    <div v-if="adminMode && open" class="shade" @click="open = false" />

    <main><RouterView :key="route.path" /></main>

    <Modal v-if="ui.ask" :title="ui.ask.title" small @close="ui.ask.done(false)">
      <p v-if="ui.ask.text" class="pre">{{ ui.ask.text }}</p>
      <div class="row end">
        <button class="btn" @click="ui.ask.done(false)">닫기</button>
        <button class="btn" :class="ui.ask.danger ? 'danger' : 'main'" @click="ui.ask.done(true)">{{ ui.ask.ok }}</button>
      </div>
    </Modal>
    <div ref="toastEl" popover="manual" class="toast" :class="{ bad: ui.toastBad }" role="status">{{ ui.toast }}</div>
  </div>
</template>

<style scoped>
.top { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; gap: 22px; min-height: 58px; padding: env(safe-area-inset-top) 20px 0; background: var(--ink); color: #fff; }
.top a, .top button { color: #d5dad6; text-decoration: none; background: none; border: 0; padding: 8px 0; cursor: pointer; white-space: nowrap; }
.top a:hover, .top button:hover, .top a.router-link-active { color: #fff; }
.top .brand { color: #fff; font-weight: 700; font-size: 18px; letter-spacing: -.02em; }
.cm { display: flex; gap: 20px; }
.cm .router-link-active { font-weight: 600; box-shadow: inset 0 -2px #7fc08f; }
.acct { margin-left: auto; display: flex; gap: 16px; font-size: 14px; }
.n { margin-left: 5px; padding: 1px 6px; border-radius: 9px; background: #7fc08f; color: var(--ink); font-size: 12px; }
.burger { display: none; }
aside { position: fixed; z-index: 15; top: 58px; bottom: 0; left: 0; width: 200px; padding: 14px 10px 24px; overflow-y: auto; background: #fff; border-right: 1px solid var(--line); }
aside p { padding: 14px 12px 4px; font-size: 13px; color: var(--sub); }
aside a { display: block; padding: 9px 12px; border-radius: 8px; text-decoration: none; font-weight: 500; }
aside a:hover { background: var(--bg); }
aside a.router-link-exact-active { background: var(--soft); color: var(--main-d); font-weight: 700; }
.admin main { margin-left: 200px; }
.admin main :deep(.page:not(.narrow)) { width: min(1280px, 100%); }
.shade { display: none; }
.toast { inset: auto; margin: 0; border: 0; left: 50%; bottom: calc(28px + env(safe-area-inset-bottom)); max-width: min(480px, calc(100vw - 32px)); padding: 12px 18px; border-radius: var(--r); background: var(--ink); color: #fff; transform: translateX(-50%); pointer-events: none; }
.toast.bad { background: var(--red); }
@media (max-width: 760px) {
  .top { flex-wrap: wrap; gap: 0 14px; padding-inline: 16px; }
  .cm { order: 3; width: calc(100% + 32px); margin: 0 -16px; padding: 0 16px; gap: 18px; overflow-x: auto; border-top: 1px solid #3a423d; }
  .acct { gap: 12px; }
  .burger { display: block; border: 1px solid #59625c !important; border-radius: 8px; padding: 5px 10px !important; }
  aside { display: none; }
  aside.open { display: block; width: 230px; }
  .shade { display: block; position: fixed; inset: 58px 0 0; z-index: 14; background: rgb(0 0 0 / .4); }
  .admin main { margin-left: 0; }
}
</style>
