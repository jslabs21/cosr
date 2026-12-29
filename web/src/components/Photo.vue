<script setup lang="ts">
import { computed, ref } from 'vue'
import { fileUrl } from '../lib/api'
/** 등록된 사진이 없으면 기본 사진, 그것도 없으면 안내 문구 */
const p = defineProps<{ path?: string | null; fallback?: string; alt: string }>()
const bad = ref(false)
const src = computed(() => (p.path && !bad.value ? fileUrl(p.path) : p.fallback))
</script>
<template>
  <img v-if="src" :src="src" :alt="alt" loading="lazy" @error="bad = true" />
  <div v-else class="none">사진 준비 중</div>
</template>
<style scoped>
img, .none { width: 100%; height: 100%; object-fit: cover; }
.none { display: grid; place-items: center; min-height: 120px; background: var(--wait); color: var(--sub); font-size: 14px; }
</style>
