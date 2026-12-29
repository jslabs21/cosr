<script setup lang="ts">
import { reactive, ref } from 'vue'
import AdminOrder from '../../components/AdminOrder.vue'
import DataGrid from '../../components/DataGrid.vue'
import Filter from '../../components/Filter.vue'
import Modal from '../../components/Modal.vue'
import Pager from '../../components/Pager.vue'
import State from '../../components/State.vue'
import UserPick from '../../components/UserPick.vue'
import { api } from '../../lib/api'
import { period, todayKst, won, ymdhm } from '../../lib/format'
import { useList } from '../../lib/list'
import { attempt, toast } from '../../lib/ui'

const f = reactive({ q: '', status: '', from: '', to: '' })
const query = ref<Record<string, unknown>>({ type: 'BOOKING' })
const search = () => { query.value = { type: 'BOOKING', ...f } }
const { rows, total, size, page, loading, error, load } = useList('/admin/orders', query)
const pick = ref(0)

// 직원이 고객 대신 예약
const add = ref(false), rooms = ref<any[]>([]), user = ref<any>(null)
const n = reactive({ space_id: 0, date: todayKst(), start_hour: 9, hours: 1, price_type: 'HOUR', depositor_name: '' })
async function openAdd() {
  if (await attempt(async () => { rooms.value = (await api.get('/rooms')).list })) { n.space_id = rooms.value[0]?.space_id ?? 0; user.value = null; n.depositor_name = ''; add.value = true }
}
async function save() {
  if (!user.value) return toast('고객을 선택해 주세요.', true)
  let id = 0
  if (await attempt(async () => { id = (await api.post('/my/bookings', { ...n, user_id: user.value.user_id, depositor_name: n.depositor_name || user.value.name })).order_id }, '예약을 등록했습니다.')) {
    add.value = false
    pick.value = id
    await load()
  }
}
</script>
<template>
  <div class="page">
    <div class="row between"><h1>예약 목록</h1><button class="btn main" @click="openAdd">대리 예약</button></div>
    <Filter :count="[f.status, f.from, f.to].filter(Boolean).length" @search="search">
      <label class="f">상태<select v-model="f.status" @change="search"><option value="">전체</option><option value="PENDING">입금 대기</option><option value="CLAIMED">입금 확인 중</option><option value="PAID">확정</option><option value="REFUND_WAIT,REFUNDED">환불</option><option value="CANCELLED,EXPIRED">취소</option></select></label>
      <label class="f">이용일(부터)<input v-model="f.from" type="date" /></label>
      <label class="f">이용일(까지)<input v-model="f.to" type="date" /></label>
      <template #main><label class="f">검색<input v-model="f.q" placeholder="고객명, 입금자명, 연락처" /></label></template>
    </Filter>
    <DataGrid clickable :rows="rows" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'order_id', name: '주문' }, { key: 'status', name: '상태' }, { key: 'space_name', name: '회의실' }, { key: 'period', name: '이용 시간' }, { key: 'user_name', name: '고객' }, { key: 'depositor_name', name: '입금자명' }, { key: 'amount', name: '금액', align: 'right' }, { key: 'created_at', name: '신청일시' }]" @pick="(r) => (pick = r.order_id)">
      <template #status="{ row }"><State :o="row as any" /></template>
      <template #period="{ row }"><span class="num">{{ period(row as any) }}</span></template>
      <template #amount="{ row }">{{ won(row.amount) }}</template>
      <template #created_at="{ row }"><span class="num">{{ ymdhm(row.created_at) }}</span></template>
    </DataGrid>
    <Pager v-if="!error" v-model="page" :total="total" :size="size" />
    <AdminOrder v-if="pick" :id="pick" @close="pick = 0" @changed="load" />

    <Modal v-if="add" title="대리 예약" @close="add = false">
      <form class="stack" @submit.prevent="save">
        <UserPick v-model="user" />
        <div class="cols">
          <label class="f">회의실<select v-model.number="n.space_id"><option v-for="r in rooms" :key="r.space_id" :value="r.space_id">{{ r.name }}</option></select></label>
          <label class="f">상품<select v-model="n.price_type"><option value="HOUR">시간제</option><option value="DAY">1일권(자정까지)</option></select></label>
          <label class="f">날짜<input v-model="n.date" type="date" :min="todayKst()" required /></label>
          <label class="f">시작<select v-model.number="n.start_hour"><option v-for="h in 24" :key="h" :value="h - 1">{{ String(h - 1).padStart(2, '0') }}:00</option></select></label>
          <label v-if="n.price_type === 'HOUR'" class="f">시간<input v-model.number="n.hours" type="number" min="1" max="24" required /></label>
          <label class="f">입금자명<input v-model="n.depositor_name" maxlength="30" :placeholder="user?.name" /></label>
        </div>
        <button class="btn main wide">예약 등록</button>
      </form>
    </Modal>
  </div>
</template>
