<script setup lang="ts">
import { computed } from 'vue'
const p = defineProps<{ total: number; size: number }>()
const page = defineModel<number>({ required: true })
const last = computed(() => Math.max(1, Math.ceil(p.total / p.size)))
</script>
<template>
  <div class="row between">
    <span class="sub small">전체 {{ total.toLocaleString('ko-KR') }}건</span>
    <div v-if="last > 1" class="row">
      <button class="btn sm" :disabled="page <= 1" @click="page--">이전</button>
      <span class="num small">{{ page }} / {{ last }}</span>
      <button class="btn sm" :disabled="page >= last" @click="page++">다음</button>
    </div>
  </div>
</template>
