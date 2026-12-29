<script setup lang="ts">
/** 선 아이콘 한 벌. 모양은 Lucide(ISC 라이선스, https://lucide.dev)에서 필요한 것만 가져옴 */
const PATHS = {
  left: 'm15 18-6-6 6-6', right: 'm9 18 6-6-6-6', close: 'M18 6 6 18M6 6l12 12', menu: 'M4 6h16M4 12h16M4 18h16',
} as const
defineProps<{ name: keyof typeof PATHS }>()
</script>
<template>
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="PATHS[name]" /></svg>
</template>
