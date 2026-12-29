<script setup lang="ts">
import { COMPANY as C, SITE_NAME } from '../lib/company'
import { useTel } from '../lib/contact'
import { tel as show } from '../lib/format'
const tel = useTel()
const rows = ([['대표', C.ceo], ['사업자등록번호', C.bizNo], ['통신판매업 신고번호', C.mailOrder], ['이메일', C.email]] as const).filter(([, v]) => v)
</script>
<template>
  <footer>
    <div class="in">
      <nav aria-label="약관"><b>{{ SITE_NAME }}</b><RouterLink to="/terms">서비스이용약관</RouterLink><RouterLink to="/privacy"><strong>개인정보처리방침</strong></RouterLink></nav>
      <p>{{ C.name }}<span>{{ C.desc }}</span></p>
      <p><span v-if="tel">전화 <a class="tel" :href="`tel:${tel}`">{{ show(tel) }}</a></span><span v-for="[k, v] in rows" :key="k">{{ k }} {{ v }}</span></p>
      <p>{{ C.address }}</p>
    </div>
  </footer>
</template>
<style scoped>
footer { background: var(--ink); color: #b9c0bb; font-size: 14px; }
.in { display: grid; gap: 4px; width: min(1200px, 100%); margin: 0 auto; padding: 32px 20px calc(40px + env(safe-area-inset-bottom)); }
nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0 24px; margin-bottom: 8px; } nav b { color: #fff; font-size: 16px; }
a { display: inline-flex; align-items: center; min-height: 44px; color: #fff; text-decoration: none; } a:hover { text-decoration: underline; text-underline-offset: 4px; }
a.tel { font-weight: 600; }
p { display: flex; align-items: center; flex-wrap: wrap; gap: 0 20px; }
@media (max-width: 760px) { .in { padding-inline: 16px; padding-bottom: calc(88px + env(safe-area-inset-bottom)); } nav b { width: 100%; } }
@media print { footer { display: none; } }
</style>
