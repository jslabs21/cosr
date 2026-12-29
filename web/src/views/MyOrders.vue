<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DataGrid, { type Col } from '../components/DataGrid.vue'
import State from '../components/State.vue'
import { api } from '../lib/api'
import { nowKst, period, periodShort, won, ymdhm } from '../lib/format'
import { useLoad } from '../lib/list'
const route = useRoute(), router = useRouter()
const pass = computed(() => route.path === '/my/passes')
const rows = ref<any[]>([]), today = ref('')
const { loading, error, load } = useLoad(() => api.get('/my/orders', { type: pass.value ? 'PASS' : 'BOOKING' }), (r) => { rows.value = r.list; today.value = r.today })

const over = (r: any) => (r.order_type === 'PASS' ? r.end_at < today.value : r.end_at <= nowKst())
const ended = (r: any) => r.order_type === 'PASS' && r.res_status === 'ACTIVE' && over(r)
/** 진행 중: 아직 이용이 끝나지 않았거나, 입금 확인·환불이 남은 신청. 가까운 날짜부터 */
const live = (r: any) => (r.res_status === 'CANCELLED' ? ['CLAIMED', 'REFUND_WAIT'].includes(r.status) : !over(r) || ['PENDING', 'CLAIMED', 'REFUND_WAIT'].includes(r.status))
const parts = computed(() => {
  const now = rows.value.filter(live).sort((a, b) => a.start_at.localeCompare(b.start_at)), past = rows.value.filter((r) => !live(r))
  return [{ name: '진행 중', rows: now }, ...(past.length ? [{ name: '지난 내역', rows: past }] : [])]
})
const cols = computed<Col[]>(() => [
  { key: 'status', name: '상태', only: 'pc' }, { key: 'space_name', name: pass.value ? '자리' : '회의실', only: 'pc' }, { key: 'period', name: pass.value ? '이용 기간' : '이용 시간', only: 'pc' },
  { key: 'amount', name: '금액', align: 'right', only: 'pc' }, { key: 'created_at', name: '신청일시', only: 'pc' },
  { key: 'one', name: pass.value ? '이용권' : '예약', only: 'phone' }, { key: 'two', name: '상태·금액', align: 'right', only: 'phone' },
])
</script>
<template>
  <div class="page">
    <div class="row between"><h1>{{ pass ? '내 이용권' : '내 예약' }}</h1>
      <RouterLink class="btn main" :to="pass ? '/seats' : '/rooms'">{{ pass ? '이용권 신청' : '회의실 예약' }}</RouterLink></div>
    <section v-for="p in parts" :key="p.name" class="stack">
      <h2>{{ p.name }}</h2>
      <DataGrid clickable :loading="loading" :error="error" :rows="p.rows" :cols="cols" @pick="(r) => router.push(`/orders/${r.order_id}`)" @retry="load">
        <template #status="{ row }"><span v-if="ended(row)" class="badge">만료</span><State v-else :o="row as any" /></template>
        <template #period="{ row }"><span class="num">{{ period(row as any) }}</span></template>
        <template #amount="{ row }">{{ won(row.amount) }}</template>
        <template #created_at="{ row }"><span class="num">{{ ymdhm(row.created_at) }}</span></template>
        <template #one="{ row }"><b class="nm">{{ row.space_name }}</b><span class="num sub">{{ periodShort(row as any) }}</span></template>
        <template #two="{ row }"><span class="st"><span v-if="ended(row)" class="badge">만료</span><State v-else :o="row as any" /><b>{{ won(row.amount) }}</b></span></template>
      </DataGrid>
    </section>
  </div>
</template>
<style scoped>
.stack { gap: 12px; }
.nm { display: block; margin-bottom: 4px; font-size: 15px; }
.st { display: grid; justify-items: end; gap: 4px; white-space: nowrap; } .st b { font-weight: 600; }
</style>
