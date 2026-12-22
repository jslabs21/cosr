<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DataGrid from '../components/DataGrid.vue'
import State from '../components/State.vue'
import { api } from '../lib/api'
import { period, won, ymdhm } from '../lib/format'
import { attempt } from '../lib/ui'
const route = useRoute(), router = useRouter()
const pass = computed(() => route.path === '/my/passes')
const rows = ref<any[]>([]), loading = ref(true), today = ref('')
void attempt(async () => { const r = await api.get('/my/orders', { type: pass.value ? 'PASS' : 'BOOKING' }); rows.value = r.list; today.value = r.today; loading.value = false })
const ended = (r: any) => pass.value && r.res_status === 'ACTIVE' && r.end_at < today.value
</script>
<template>
  <div class="page">
    <div class="row between"><h1>{{ pass ? '내 이용권' : '내 예약' }}</h1>
      <RouterLink class="btn main" :to="pass ? '/seats' : '/rooms'">{{ pass ? '이용권 신청' : '회의실 예약' }}</RouterLink></div>
    <DataGrid clickable :loading="loading" :rows="rows" :cols="[
      { key: 'status', name: '상태' }, { key: 'space_name', name: pass ? '자리' : '회의실' }, { key: 'period', name: pass ? '이용 기간' : '이용 시간' }, { key: 'amount', name: '금액', align: 'right' }, { key: 'created_at', name: '신청일시' }]"
      @pick="(r) => router.push(`/orders/${r.order_id}`)">
      <template #status="{ row }"><span v-if="ended(row)" class="badge">만료</span><State v-else :o="row as any" /></template>
      <template #period="{ row }"><span class="num">{{ period(row as any) }}</span></template>
      <template #amount="{ row }">{{ won(row.amount) }}</template>
      <template #created_at="{ row }"><span class="num">{{ ymdhm(row.created_at) }}</span></template>
    </DataGrid>
  </div>
</template>
