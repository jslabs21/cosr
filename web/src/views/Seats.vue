<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DateNav from '../components/DateNav.vue'
import PromoLine from '../components/PromoLine.vue'
import SeatPick, { type Seat } from '../components/SeatPick.vue'
import SitePage from '../components/SitePage.vue'
import Wait from '../components/Wait.vue'
import { api } from '../lib/api'
import { pickDay } from '../lib/format'
import { useLoad } from '../lib/list'
import { term } from '../lib/site'
const router = useRouter(), route = useRoute()
const start = ref(pickDay(route.query.start)), months = ref(Number(route.query.months) || 1)
const d = ref<{ start: string; end: string; months: number; terms: number[]; promo: { name: string; end_date: string | null } | null; list: Seat[] }>()
const { loading, error, load } = useLoad(() => api.get('/seats', { start: start.value, months: months.value }), (r) => { d.value = r; months.value = r.months })
// 로그인하고 돌아와도 고른 기간과 시작일이 남도록 주소에 적는다
watch([start, months], () => { void router.replace({ query: { start: start.value, months: months.value } }); void load() })
</script>
<template>
  <SitePage title="월별 예약" lead="기간과 시작일을 정하고 빈자리를 고르세요.">
    <div v-if="d" class="card row between">
      <div class="row"><b>기간</b>
        <button v-for="t in d.terms" :key="t" class="btn sm" :class="{ main: t === months }" :aria-pressed="t === months" @click="months = t">{{ term(t) }}</button>
      </div>
      <div class="row"><b>시작일</b><DateNav v-model="start" /></div>
      <p class="num">{{ d.start }} ~ {{ d.end }} 이용</p>
    </div>
    <PromoLine :promo="d?.promo" />
    <Wait v-if="error || !d" :error="error" :rows="[80, 240, 240]" @retry="load" />
    <p v-else-if="!d.list.length" class="card sub none">NO DATA</p>
    <SeatPick v-else :list="d.list" :start="d.start" :unit="term(d.months)" :when="`${d.start} ~ ${d.end}`" :loading="loading" @reload="load">
      <template #note><p class="warn">입금이 확인된 뒤의 중도 해지는 직원에게 문의해 주세요. 회의실 이용료는 포함되지 않습니다.</p></template>
    </SeatPick>
  </SitePage>
</template>
<style scoped>.none { padding: 44px 16px; text-align: center; }</style>
