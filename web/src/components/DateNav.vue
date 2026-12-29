<script setup lang="ts">
import { computed } from 'vue'
import Icon from './Icon.vue'
import { addDays, MAX_AHEAD, todayKst, WEEK, weekday } from '../lib/format'
/** 오늘부터 90일 안의 날짜 선택 */
const date = defineModel<string>({ required: true })
const min = todayKst(), max = addDays(min, MAX_AHEAD)
const set = (v: string) => { if (v >= min && v <= max) date.value = v }
const label = computed(() => `${WEEK[weekday(date.value)]}요일`)
</script>
<template>
  <div class="row nav">
    <button type="button" class="btn sm ic" :disabled="date <= min" aria-label="전날" @click="set(addDays(date, -1))"><Icon name="left" /></button>
    <input type="date" :value="date" :min="min" :max="max" aria-label="날짜" @change="set(($event.target as HTMLInputElement).value)" />
    <span class="sub">{{ label }}</span>
    <button type="button" class="btn sm ic" :disabled="date >= max" aria-label="다음 날" @click="set(addDays(date, 1))"><Icon name="right" /></button>
  </div>
</template>
<style scoped>
.nav { flex-wrap: nowrap; } input { width: auto !important; } span { white-space: nowrap; }
@media (max-width: 400px) { .nav { gap: 4px; } input { padding-inline: 8px !important; } }
@media (max-width: 340px) { span { display: none; } }
</style>
