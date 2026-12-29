<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from './components/Icon.vue'
import Modal from './components/Modal.vue'
import { useAuth } from './lib/auth'
import { ADMIN_MENU } from './lib/menu'
import { attempt, ui } from './lib/ui'

const auth = useAuth(), route = useRoute(), router = useRouter()
const open = ref(false)
const adminMode = computed(() => auth.isStaff && auth.user?.must_change_pw === 'N')
watch(() => route.fullPath, () => { open.value = false; if (auth.user?.must_change_pw === 'N') void auth.refreshUnread() })

const customerMenu = computed(() => [
  { to: '/rooms', name: '회의실' }, { to: '/seats', name: '월 이용권' },
  ...(auth.user ? [{ to: '/my/bookings', name: '내 예약' }, { to: '/my/passes', name: '내 이용권' }, { to: '/notices', name: '공지' }] : []),
])
const adminMenu = computed(() => ADMIN_MENU.filter((g) => !g.admin || auth.isAdmin))
// 알림 문구를 popover로 띄워야 열려 있는 창(dialog) 위에 보인다
const toastEl = ref<HTMLElement>()
watch(() => ui.toast, (t) => { toastEl.value?.hidePopover(); if (t) toastEl.value?.showPopover() }, { flush: 'post' })
// 휴대폰에서는 상단이 두 줄이 되거나 상태 표시줄만큼 높아진다. 메뉴는 실제 높이 바로 아래에 붙인다
const topEl = ref<HTMLElement>(), topH = ref(58)
onMounted(() => new ResizeObserver(() => { topH.value = topEl.value!.offsetHeight }).observe(topEl.value!, { box: 'border-box' }))
async function logout() { if (await attempt(() => auth.logout())) await router.push('/login') }
</script>

<template>
  <div :class="{ admin: adminMode }" :style="{ '--top': `${topH}px` }">
    <header ref="topEl" class="top">
      <button v-if="adminMode" class="burger" :aria-expanded="open" @click="open = !open"><Icon :name="open ? 'close' : 'menu'" />메뉴</button>
      <RouterLink class="brand" :to="adminMode ? '/admin' : '/'">공유오피스</RouterLink>
      <nav v-if="!adminMode" class="cm" aria-label="주 메뉴">
        <RouterLink v-for="m in customerMenu" :key="m.to" :to="m.to">{{ m.name }}</RouterLink>
      </nav>
      <div class="acct">
        <template v-if="auth.user">
          <RouterLink to="/notifications">알림<b v-if="auth.unread" class="n">{{ auth.unread > 99 ? '99+' : auth.unread }}</b></RouterLink>
          <RouterLink to="/me" class="own">{{ auth.user.name }}</RouterLink>
          <button class="own" @click="logout">로그아웃</button>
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
        <!-- 휴대폰에서는 상단을 한 줄로 두려고 이름과 로그아웃을 메뉴 안에 둔다 -->
        <div class="mine"><p>{{ auth.user?.name }}</p><RouterLink to="/me">내 정보</RouterLink><button @click="logout">로그아웃</button></div>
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
.top { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; gap: 24px; min-height: 60px; padding: env(safe-area-inset-top) 20px 0; background: var(--ink); color: #fff; }
.top a, .top button { display: inline-flex; align-items: center; min-height: 44px; color: #d5dad6; text-decoration: none; background: none; border: 0; padding: 0; cursor: pointer; white-space: nowrap; }
.top a:hover, .top button:hover, .top a.router-link-active { color: #fff; }
.top .brand { color: #fff; font-weight: 700; font-size: 18px; letter-spacing: -.02em; }
.cm { display: flex; gap: 20px; }
.cm .router-link-active { font-weight: 600; box-shadow: inset 0 -2px var(--lime); }
.acct { margin-left: auto; display: flex; gap: 16px; font-size: 14px; }
.n { margin-left: 4px; padding: 0 6px; border-radius: 10px; background: var(--lime); color: var(--ink); font-size: 12px; }
.top .burger { display: none; }
aside { position: fixed; z-index: 15; top: var(--top); bottom: 0; left: 0; width: 200px; padding: 4px 8px calc(8px + env(safe-area-inset-bottom)); overflow-y: auto; background: #fff; border-right: 1px solid var(--line); }
aside p { padding: 6px 12px 0; font-size: 13px; color: var(--sub); }
aside a, .mine button { display: flex; align-items: center; width: 100%; min-height: var(--tap); padding: 0 12px; border: 0; border-radius: var(--r); background: none; text-decoration: none; font-weight: 500; cursor: pointer; }
.mine { display: none; }
aside a:hover, .mine button:hover { background: var(--bg); }
aside a.router-link-exact-active { background: var(--soft); color: var(--main-d); font-weight: 700; }
.admin main { margin-left: 200px; }
.admin main :deep(.page:not(.narrow)) { width: min(1280px, 100%); }
.shade { display: none; }
.toast { inset: auto; margin: 0; border: 0; left: 50%; bottom: calc(28px + env(safe-area-inset-bottom)); max-width: min(480px, calc(100vw - 32px)); padding: 12px 16px; border-radius: var(--r); background: var(--ink); color: #fff; transform: translateX(-50%); pointer-events: none; }
.toast.bad { background: var(--red); }
@media print {
  .top, aside, .shade, .toast { display: none; }
  .admin main { margin-left: 0; }
}
@media (max-width: 760px) {
  .top { flex-wrap: wrap; gap: 0 12px; min-height: 52px; padding-inline: 16px; }
  .cm { order: 3; width: calc(100% + 32px); margin: 0 -16px; padding: 0 16px; gap: 20px; overflow-x: auto; border-top: 1px solid #3a423d; }
  .admin .own { display: none; } .mine { display: block; margin-top: 8px; border-top: 1px solid var(--line); }
  .acct { gap: 12px; }
  .top .burger { display: inline-flex; gap: 8px; margin-left: -8px; padding: 0 8px; color: #fff; }
  aside { display: none; }
  aside.open { display: block; width: 240px; }
  .shade { display: block; position: fixed; inset: var(--top) 0 0; z-index: 14; background: rgb(0 0 0 / .4); }
  .admin main { margin-left: 0; }
}
</style>
