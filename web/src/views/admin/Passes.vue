<script setup lang="ts">
import { ref } from 'vue'
import AdminOrder from '../../components/AdminOrder.vue'
import DataGrid from '../../components/DataGrid.vue'
import Pager from '../../components/Pager.vue'
import State from '../../components/State.vue'
import { todayKst, won } from '../../lib/format'
import { useList } from '../../lib/list'
const query = ref({ state: 'ACTIVE' }), pick = ref(0)
const TABS = [['ACTIVE', '사용 중'], ['ENDING', '만료 예정'], ['HOLD', '입금 전'], ['ENDED', '만료'], ['CANCELLED', '취소']]
const { rows, total, size, page, loading, load } = useList('/admin/passes', query)
</script>
<template>
  <div class="page">
    <h1>월 이용권</h1>
    <div class="tabs"><button v-for="[k, name] in TABS" :key="k" :class="{ on: query.state === k }" @click="query.state = k">{{ name }}</button></div>
    <DataGrid clickable :rows="rows" :loading="loading" :cols="[{ key: 'space_name', name: '자리' }, { key: 'product_name', name: '상품' }, { key: 'user_name', name: '고객' }, { key: 'user_phone', name: '연락처' }, { key: 'start_at', name: '시작일' }, { key: 'end_at', name: '종료일' }, { key: 'amount', name: '금액', align: 'right' }, { key: 'status', name: '상태' }]" @pick="(r) => (pick = r.order_id)">
      <template #amount="{ row }">{{ won(row.amount) }}</template>
      <template #status="{ row }"><span v-if="row.res_status === 'ACTIVE' && row.end_at < todayKst()" class="badge">만료</span><State v-else :o="row as any" /></template>
    </DataGrid>
    <Pager v-model="page" :total="total" :size="size" />
    <AdminOrder v-if="pick" :id="pick" @close="pick = 0" @changed="load" />
  </div>
</template>
