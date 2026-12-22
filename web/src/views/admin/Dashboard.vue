<script setup lang="ts">
import { ref } from 'vue'
import AdminOrder from '../../components/AdminOrder.vue'
import DataGrid from '../../components/DataGrid.vue'
import State from '../../components/State.vue'
import { api } from '../../lib/api'
import { period, won, ymd } from '../../lib/format'
import { attempt } from '../../lib/ui'
const d = ref<any>(), pick = ref(0)
const load = () => attempt(async () => { d.value = await api.get('/admin/dashboard') })
void load()
</script>
<template>
  <div class="page">
    <div class="row between"><h1>대시보드</h1><span v-if="d" class="sub">{{ ymd(d.today) }}</span></div>
    <div v-if="d" class="tiles">
      <RouterLink to="/admin/deposits" class="card" :class="{ hot: d.summary.claimed }"><span>입금 확인 요청</span><b class="num">{{ d.summary.claimed }}건</b><small>입금 대기 {{ d.summary.pending }}건</small></RouterLink>
      <RouterLink v-if="d.summary.deposit_open" to="/admin/bank-deposits" class="card hot"><span>확인할 입금내역</span><b class="num">{{ d.summary.deposit_open }}건</b></RouterLink>
      <RouterLink to="/admin/refunds" class="card" :class="{ hot: d.summary.refund_wait }"><span>환불 대기</span><b class="num">{{ d.summary.refund_wait }}건</b></RouterLink>
      <RouterLink to="/admin/calendar" class="card"><span>오늘 확정 예약</span><b class="num">{{ d.summary.today_bookings }}건</b></RouterLink>
      <RouterLink to="/admin/passes" class="card"><span>이용 중인 이용권</span><b class="num">{{ d.summary.active_passes }}건</b></RouterLink>
      <div class="card"><span>이번 달 매출</span><b class="num">{{ won(d.summary.sales - d.summary.refunds) }}</b><small class="num">입금 {{ won(d.summary.sales) }}, 환불 {{ won(d.summary.refunds) }}</small></div>
    </div>
    <h2>오늘 예약</h2>
    <DataGrid clickable :loading="!d" :rows="d?.today_list ?? []" :cols="[{ key: 'period', name: '이용 시간' }, { key: 'space_name', name: '회의실' }, { key: 'user_name', name: '고객' }, { key: 'user_phone', name: '연락처' }, { key: 'status', name: '상태' }]" @pick="(r: any) => (pick = r.order_id)">
      <template #period="{ row }"><span class="num">{{ period(row as any) }}</span></template>
      <template #status="{ row }"><State :o="row as any" /></template>
    </DataGrid>
    <AdminOrder v-if="pick" :id="pick" @close="pick = 0" @changed="load" />
  </div>
</template>
<style scoped>
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
.tiles .card { display: grid; gap: 4px; align-content: start; padding: 16px; text-decoration: none; }
.tiles span, .tiles small { color: var(--sub); } .tiles b { font-size: 24px; letter-spacing: -.02em; }
.hot { border-color: var(--main); background: var(--soft); }
</style>
