<script setup lang="ts">
import { computed } from 'vue'
/** 시작 시간과 인원 조건. 첫 화면과 회의실 목록이 같이 쓴다. 빈 값은 상관없음 */
export interface Find { from: number | ''; people: number | '' }
const f = defineModel<Find>({ required: true })
const hours = computed(() => Array.from({ length: 24 }, (_, h) => h))
</script>
<template>
  <label class="f">시작 시간<select v-model="f.from"><option value="">상관없음</option><option v-for="h in hours" :key="h" :value="h">{{ String(h).padStart(2, '0') }}:00부터</option></select></label>
  <label class="f">인원<select v-model="f.people"><option value="">상관없음</option><option v-for="n in 20" :key="n" :value="n">{{ n }}명</option></select></label>
</template>
