<script setup lang="ts">
import { computed } from 'vue'
import { addDays, todayKst, WEEK, weekday } from '../lib/format'
/** 오늘부터 90일 안의 날짜 선택 (서버의 MAX_AHEAD_DAYS와 같음) */
const date = defineModel<string>({ required: true })
const min = todayKst(), max = addDays(min, 90)
const set = (v: string) => { if (v >= min && v <= max) date.value = v }
const label = computed(() => `${WEEK[weekday(date.value)]}요일`)
</script>
<template>
  <div class="row nav">
    <button type="button" class="btn sm" :disabled="date <= min" aria-label="전날" @click="set(addDays(date, -1))">‹</button>
    <input type="date" :value="date" :min="min" :max="max" aria-label="날짜" @change="set(($event.target as HTMLInputElement).value)" />
    <span class="sub">{{ label }}</span>
    <button type="button" class="btn sm" :disabled="date >= max" aria-label="다음 날" @click="set(addDays(date, 1))">›</button>
  </div>
</template>
<style scoped>.nav { flex-wrap: nowrap; } input { width: auto !important; } span { white-space: nowrap; }</style>
