<script setup lang="ts">
import { computed, ref } from 'vue'
import Wait from './Wait.vue'
import { api } from '../lib/api'
import { useTel } from '../lib/contact'
import { tel as show } from '../lib/format'
import { privacy, terms } from '../lib/legal'
import { useLoad } from '../lib/list'
/** 약관 본문. 약관 화면과 가입 화면의 [보기] 창이 같이 쓴다. 입금기한과 환불 기준은 운영 설정의 현재 값을 쓴다 */
const { kind } = defineProps<{ kind: 'terms' | 'privacy' }>(), isTerms = kind === 'terms'
const tel = useTel()
const h = ref<{ deposit_due_hours: number; refund_limit_hours: number }>()
const { error, load } = useLoad(() => (isTerms ? api.get('/home') : Promise.resolve(undefined)), (r) => { h.value = r })
const list = computed(() => (isTerms ? h.value && terms({ depositHours: h.value.deposit_due_hours, refundHours: h.value.refund_limit_hours }) : privacy(show(tel.value) === '-' ? '' : show(tel.value))))
</script>
<template>
  <div class="legal">
    <p class="warn">오픈 전 초안입니다. 시행일은 오픈일에 맞춰 정합니다.</p>
    <Wait v-if="error || !list" :error="error" :rows="[120, 120, 120]" @retry="load" />
    <section v-for="a in list" v-else :key="a.title">
      <h2>{{ a.title }}</h2>
      <p v-for="t in a.text" :key="t">{{ t }}</p>
      <div v-if="a.table" class="wrap"><table>
        <thead><tr><th v-for="x in a.table.head" :key="x">{{ x }}</th></tr></thead>
        <tbody><tr v-for="row in a.table.rows" :key="row[0]"><td v-for="(x, i) in row" :key="i">{{ x }}</td></tr></tbody>
      </table></div>
      <p v-for="t in a.after" :key="t">{{ t }}</p>
      <ul v-if="a.list"><li v-for="t in a.list" :key="t">{{ t }}</li></ul>
    </section>
  </div>
</template>
<style scoped>
.legal { display: grid; grid-template-columns: minmax(0, 1fr); gap: 28px; }
section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; } ul { display: grid; gap: 4px; margin: 0; padding-left: 20px; }
.wrap { overflow-x: auto; background: #fff; border: 1px solid var(--line); border-radius: var(--r-l); }
table { width: 100%; border-collapse: collapse; font-size: 14px; } th, td { padding: 12px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--line-2); min-width: 88px; } th { text-align: center; background: var(--head); color: var(--sub); font-size: 13px; } tr:last-child td { border-bottom: 0; }
</style>
