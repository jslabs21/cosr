<script setup lang="ts">
import { ref } from 'vue'
import AdminOrder from '../../components/AdminOrder.vue'
import DataGrid from '../../components/DataGrid.vue'
import Pager from '../../components/Pager.vue'
import { period, won, ymdhm } from '../../lib/format'
import { useList } from '../../lib/list'
const query = ref({ status: 'CLAIMED', sort: 'oldest' }), pick = ref(0)
const { rows, total, size, page, loading, error, load } = useList('/admin/orders', query)
</script>
<template>
  <div class="page">
    <div class="row between"><h1>입금 확인</h1><button class="btn" @click="load">새로고침</button></div>
    <div class="tabs">
      <button :class="{ on: query.status === 'CLAIMED' }" @click="query.status = 'CLAIMED'">확인 요청</button>
      <button :class="{ on: query.status === 'PENDING' }" @click="query.status = 'PENDING'">입금 대기</button>
    </div>
    <p class="sub">{{ query.status === 'CLAIMED' ? '고객이 "입금했어요"를 누른 신청입니다. 자동 취소되지 않으니 통장을 보고 처리해 주세요.' : '아직 알림이 없는 신청입니다. 입금기한이 지나면 자동 취소됩니다.' }}</p>
    <DataGrid clickable :rows="rows" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'at', name: query.status === 'CLAIMED' ? '요청일시' : '입금기한' }, { key: 'depositor_name', name: '입금자명' }, { key: 'amount', name: '금액', align: 'right' }, { key: 'user_name', name: '고객' }, { key: 'space_name', name: '공간' }, { key: 'period', name: '이용' }]" @pick="(r) => (pick = r.order_id)">
      <template #at="{ row }"><span class="num">{{ ymdhm(query.status === 'CLAIMED' ? row.claimed_at : row.due_at) }}</span></template>
      <template #depositor_name="{ row }"><b>{{ row.depositor_name }}</b> <span v-if="row.res_status === 'CANCELLED'" class="badge amber">취소됨</span></template>
      <template #amount="{ row }"><b>{{ won(row.amount) }}</b></template>
      <template #period="{ row }"><span class="num">{{ period(row as any) }}</span></template>
    </DataGrid>
    <Pager v-if="!error" v-model="page" :total="total" :size="size" />
    <AdminOrder v-if="pick" :id="pick" @close="pick = 0" @changed="load" />
  </div>
</template>
