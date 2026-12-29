<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { SITE_MENU, inGroup } from '../lib/site'
/** 고객 사이트 안쪽 화면의 틀: 왼쪽에 서브메뉴(휴대폰은 위에 탭), 위에 경로와 제목 */
defineProps<{ title: string; lead?: string }>()
const route = useRoute()
const g = computed(() => SITE_MENU.find((x) => inGroup(x, route.path))!)
</script>
<template>
  <div class="page site">
    <nav class="side" :aria-label="`${g.group} 메뉴`">
      <p>{{ g.group }}</p>
      <RouterLink v-for="[to, name] in g.items" :key="to" :to="to">{{ name }}</RouterLink>
    </nav>
    <div class="body">
      <header>
        <p class="path sub small"><RouterLink to="/">홈</RouterLink><span aria-hidden="true">/</span>{{ g.group }}<span aria-hidden="true">/</span>{{ title }}</p>
        <h1>{{ title }}</h1>
        <p v-if="lead" class="lead">{{ lead }}</p>
      </header>
      <slot />
    </div>
  </div>
</template>
<style scoped>
.page.site { width: min(1200px, 100%); grid-template-columns: 184px minmax(0, 1fr); gap: 40px; align-items: start; }
.side { position: sticky; top: calc(var(--top) + 24px); display: grid; }
.side p { padding: 0 12px 12px; font-size: 20px; font-weight: 700; letter-spacing: -.02em; border-bottom: 2px solid var(--ink); }
.side a { display: flex; align-items: center; min-height: 48px; padding: 0 12px; border-bottom: 1px solid var(--line); text-decoration: none; }
.side a:hover { background: var(--hover); }
.side a.router-link-exact-active { color: var(--main); font-weight: 700; }
.body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; }
header { display: grid; gap: 8px; } header h1 { font-size: 28px; }
.lead { max-width: 60ch; font-size: 16px; }
.path { display: flex; gap: 8px; } .path a { text-decoration: none; } .path a:hover { text-decoration: underline; }
@media (max-width: 760px) {
  .page.site { grid-template-columns: minmax(0, 1fr); gap: 20px; padding-top: 0; }
  .side { position: static; display: flex; gap: 4px; margin: 0 -16px; padding: 0 8px; overflow-x: auto; background: #fff; border-bottom: 1px solid var(--line); }
  .side p { display: none; }
  .side a { flex: none; padding: 0 12px; border-bottom: 2px solid transparent; color: var(--sub); font-weight: 600; }
  .side a.router-link-exact-active { border-color: var(--main); color: var(--ink); }
  header h1 { font-size: 24px; }
}
</style>
