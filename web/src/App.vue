<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ConsultBox from './components/ConsultBox.vue'
import Icon from './components/Icon.vue'
import Modal from './components/Modal.vue'
import SiteFooter from './components/SiteFooter.vue'
import { useAuth } from './lib/auth'
import { SITE_NAME } from './lib/company'
import { ADMIN_MENU } from './lib/menu'
import { inGroup, MY_MENU, SITE_MENU } from './lib/site'
import { attempt, ui } from './lib/ui'

const auth = useAuth(), route = useRoute(), router = useRouter()
const open = ref(false), drop = ref('') // 휴대폰 메뉴가 열렸는지, 펼친 메인 메뉴 이름
const staff = computed(() => auth.isStaff && auth.user?.must_change_pw === 'N')
const role = computed(() => (auth.isAdmin ? '최종관리자' : '직원'))
/** 직원도 고객 사이트 화면에서는 고객이 보는 모양으로 보고, 맨 위에 미리보기 표시줄을 둔다 */
const adminMode = computed(() => staff.value && !route.meta.site), preview = computed(() => staff.value && !!route.meta.site)
/** 예약 상담 상자는 고객 사이트에만. 신청서를 쓰는 회의실 예약 화면과 직원의 미리보기에서는 띄우지 않는다 */
const consult = computed(() => !!route.meta.site && !preview.value && !route.path.startsWith('/rooms/') && !['/terms', '/privacy'].includes(route.path)), docked = ref(false)
watch(() => route.fullPath, () => { open.value = false; drop.value = ''; if (auth.user?.must_change_pw === 'N') void auth.refreshUnread() })

const siteMenu = computed(() => (auth.user && !auth.isStaff ? [...SITE_MENU, MY_MENU] : SITE_MENU))
const sideMenu = computed(() => (adminMode.value ? ADMIN_MENU.filter((g) => !g.admin || auth.isAdmin) : siteMenu.value))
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
    <div ref="topEl" class="head">
    <div v-if="preview" class="peek"><p><b>{{ role }}</b>{{ auth.isAdmin ? '로' : '으로' }} 고객 화면을 미리 보는 중</p><RouterLink to="/admin" class="btn sm">관리 화면으로</RouterLink></div>
    <header class="top">
      <button class="burger" :aria-expanded="open" @click="open = !open"><Icon :name="open ? 'close' : 'menu'" />메뉴</button>
      <RouterLink class="brand" :to="adminMode ? '/admin' : '/'"><template v-if="adminMode"><span class="own">{{ SITE_NAME }}</span>관리 화면</template><template v-else>{{ SITE_NAME }}</template></RouterLink>
      <nav v-if="!adminMode" class="cm" aria-label="주 메뉴">
        <div v-for="g in siteMenu" :key="g.group" @mouseenter="drop = g.group" @mouseleave="drop = ''" @focusin="drop = g.group" @focusout="drop = ''" @keydown.esc="drop = ''">
          <RouterLink :to="g.items[0][0]" :class="{ here: inGroup(g, route.path) }">{{ g.group }}</RouterLink>
          <ul v-show="drop === g.group"><li v-for="[to, name] in g.items" :key="to"><RouterLink :to="to">{{ name }}</RouterLink></li></ul>
        </div>
      </nav>
      <div class="acct">
        <RouterLink v-if="adminMode" to="/?preview=1" class="own">고객 사이트</RouterLink>
        <template v-if="auth.user">
          <RouterLink to="/notifications">알림<b v-if="auth.unread" class="n">{{ auth.unread > 99 ? '99+' : auth.unread }}</b></RouterLink>
          <RouterLink to="/me" class="own">{{ auth.user.name }}</RouterLink>
          <span v-if="adminMode" class="role">{{ role }}</span>
          <button class="own" @click="logout">로그아웃</button>
        </template>
        <RouterLink v-else to="/login">로그인</RouterLink>
      </div>
    </header>
    </div>

    <aside :class="{ open, cust: !adminMode }">
      <nav :aria-label="adminMode ? '관리 메뉴' : '전체 메뉴'">
        <template v-for="g in sideMenu" :key="g.group">
          <p>{{ g.group }}</p>
          <RouterLink v-for="[to, name] in g.items" :key="to" :to="to">{{ name }}</RouterLink>
        </template>
        <!-- 휴대폰에서는 상단을 한 줄로 두려고 이름과 로그아웃을 메뉴 안에 둔다 -->
        <div v-if="auth.user" class="mine"><p>{{ auth.user.name }}</p><RouterLink v-if="adminMode" to="/?preview=1">고객 사이트</RouterLink><RouterLink to="/me">내 정보</RouterLink><button @click="logout">로그아웃</button></div>
      </nav>
    </aside>
    <div v-if="open" class="shade" @click="open = false" />

    <main :class="{ docked, consult }"><RouterView :key="route.path" /><ConsultBox v-if="consult" v-model:docked="docked" /></main>
    <SiteFooter v-if="!adminMode" />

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
.head { position: sticky; top: 0; z-index: 20; padding-top: env(safe-area-inset-top); background: var(--ink); }
.peek { display: flex; align-items: center; justify-content: center; gap: 4px 16px; padding: 6px 20px; background: var(--amber-bg); }
.top { display: flex; align-items: center; gap: 24px; min-height: 60px; padding: 0 20px; color: #fff; }
.top a, .top button { display: inline-flex; align-items: center; min-height: 44px; color: #d5dad6; text-decoration: none; background: none; border: 0; padding: 0; cursor: pointer; white-space: nowrap; }
.top a:hover, .top button:hover, .top a.router-link-active, .top a.here { color: #fff; }
.top .brand { gap: 8px; color: #fff; font-weight: 700; font-size: 18px; letter-spacing: -.02em; }
.cm { display: flex; align-self: stretch; }
.cm > div { position: relative; display: flex; }
.cm > div > a { min-height: 60px; padding: 0 16px; font-weight: 600; } .cm > div > a.here { box-shadow: inset 0 -3px var(--lime); }
.cm ul { position: absolute; top: 100%; left: 0; min-width: 160px; margin: 0; padding: 8px; list-style: none; background: #fff; border: 1px solid var(--line); border-radius: 0 0 var(--r) var(--r); }
.top .cm ul a { display: flex; padding: 0 12px; border-radius: var(--r-s); color: var(--ink); } .top .cm ul a:hover { background: var(--bg); } .top .cm ul a.router-link-exact-active { color: var(--main); font-weight: 700; }
.acct { margin-left: auto; display: flex; gap: 16px; font-size: 14px; }
.role { align-self: center; padding: 2px 8px; border-radius: var(--r-s); background: var(--ink); color: #fff; font-size: 13px; font-weight: 600; white-space: nowrap; }
/* 관리 화면의 상단은 고객 화면(검정)과 달리 흰색으로 두어 한눈에 구별한다 */
.admin .head { background: #fff; border-bottom: 1px solid var(--line); }
.admin .top :is(a, button) { color: var(--sub); } .admin .top :is(a:hover, button:hover, a.router-link-active, .brand, .burger) { color: var(--ink); }
.n { margin-left: 4px; padding: 0 6px; border-radius: 10px; background: var(--lime); color: var(--ink); font-size: 12px; }
.top .burger { display: none; }
aside { position: fixed; z-index: 15; top: var(--top); bottom: 0; left: 0; width: 200px; padding: 4px 8px calc(8px + env(safe-area-inset-bottom)); overflow-y: auto; background: #fff; border-right: 1px solid var(--line); }
aside p { padding: 6px 12px 0; font-size: 13px; color: var(--sub); }
aside a, .mine button { display: flex; align-items: center; width: 100%; min-height: var(--tap); padding: 0 12px; border: 0; border-radius: var(--r); background: none; text-decoration: none; font-weight: 500; cursor: pointer; }
.mine, aside.cust { display: none; }
aside a:hover, .mine button:hover { background: var(--bg); }
aside a.router-link-exact-active { background: var(--soft); color: var(--main-d); font-weight: 700; }
.admin main { margin-left: 200px; }
main { position: relative; min-height: calc(100dvh - var(--top)); } main.docked { padding-right: 288px; } main.consult:not(.docked) { padding-bottom: 56px; }
.admin main :deep(.page:not(.narrow)) { width: min(1280px, 100%); }
.shade { display: none; }
.toast { inset: auto; margin: 0; border: 0; left: 50%; bottom: calc(28px + env(safe-area-inset-bottom)); max-width: min(480px, calc(100vw - 32px)); padding: 12px 16px; border-radius: var(--r); background: var(--ink); color: #fff; transform: translateX(-50%); pointer-events: none; }
.toast.bad { background: var(--red); }
@media print {
  .head, aside, .shade, .toast { display: none; }
  .admin main { margin-left: 0; }
}
/* 로그인하면 메뉴와 계정이 한 줄에 다 들어가지 않는 폭부터 메뉴 버튼으로 바꾼다 */
@media (max-width: 960px) {
  .top { gap: 0 12px; min-height: 52px; padding-inline: 16px; }
  .cm, .own { display: none !important; }
  .top .brand { display: block; flex: 0 1 auto; min-width: 0; min-height: 0; overflow: hidden; text-overflow: ellipsis; } .mine { display: block; margin-top: 8px; border-top: 1px solid var(--line); }
  .acct { gap: 12px; }
  .top .burger { display: inline-flex; gap: 8px; margin-left: -8px; padding: 0 8px; color: #fff; }
  aside { display: none; }
  aside.open { display: block; width: 260px; }
  .shade { display: block; position: fixed; inset: var(--top) 0 0; z-index: 14; background: rgb(0 0 0 / .4); }
  .admin main { margin-left: 0; }
}
</style>
