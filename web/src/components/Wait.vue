<script setup lang="ts">
/** 첫 조회를 기다리는 동안 자리를 잡아 두고, 실패하면 그 자리에서 다시 조회하게 한다. rows는 자리 높이(px) */
defineProps<{ error?: string; rows: number[] }>()
const emit = defineEmits<{ retry: [] }>()
</script>
<template>
  <div v-if="error" class="card stack fail" role="alert"><p>{{ error }}</p><button type="button" class="btn" @click="emit('retry')">다시 조회</button></div>
  <div v-else class="stack" role="status" aria-label="불러오는 중"><div v-for="(h, i) in rows" :key="i" class="hold" :style="{ height: `${h}px` }" /></div>
</template>
<style scoped>
.fail { justify-items: center; padding-block: 32px; text-align: center; }
.hold { border-radius: var(--r-l); background: var(--wait); }
</style>
