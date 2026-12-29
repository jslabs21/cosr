<script setup lang="ts">
import { useRoute } from 'vue-router'
import LegalText from '../components/LegalText.vue'
const kind = useRoute().path === '/terms' ? 'terms' : 'privacy'
</script>
<template>
  <div class="page legal">
    <h1>{{ kind === 'terms' ? '서비스이용약관' : '개인정보처리방침' }}</h1>
    <nav aria-label="약관"><RouterLink to="/terms">서비스이용약관</RouterLink><RouterLink to="/privacy">개인정보처리방침</RouterLink></nav>
    <LegalText :kind="kind" />
  </div>
</template>
<style scoped>
.page.legal { width: min(860px, 100%); gap: 28px; }
h1 { padding-top: 16px; font-size: 28px; text-align: center; }
nav { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; border-radius: var(--r-l); background: var(--wait); }
nav a { display: grid; place-items: center; min-height: 48px; border-radius: var(--r); color: var(--sub); font-weight: 600; text-decoration: none; } nav a:hover { color: var(--ink); } nav a.router-link-exact-active { background: var(--ink); color: #fff; }
</style>
