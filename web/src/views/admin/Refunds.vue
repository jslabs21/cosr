<script setup lang="ts">
import { ref } from 'vue'
import AccountFields from '../../components/AccountFields.vue'
import DataGrid from '../../components/DataGrid.vue'
import Modal from '../../components/Modal.vue'
import Pager from '../../components/Pager.vue'
import { api } from '../../lib/api'
import { period, tel, won, ymdhm } from '../../lib/format'
import { useList } from '../../lib/list'
import { ask, attempt, latestOnly } from '../../lib/ui'
const query = ref({ status: 'WAIT' })
const { rows, total, size, page, loading, error, load } = useList('/admin/refunds', query)
const cur = ref<any>(null), acc = ref<any>(null), edit = ref(false), checked = ref(false), busy = ref(false)
const form = ref({ bank_name: '', account_no: '', holder_name: '' })
const latest = latestOnly() // 늦게 온 다른 건의 계좌가 보이면 잘못 송금할 수 있다
async function open(r: any) {
  cur.value = r
  acc.value = null
  edit.value = false
  checked.value = false
  form.value = { bank_name: '', account_no: '', holder_name: '' }
  if (r.refund_status === 'WAIT' && r.has_account) await latest(() => api.get(`/admin/refunds/${r.refund_id}/account`), (a) => { if (cur.value?.refund_id === r.refund_id) acc.value = a })
}
async function act(path: string, okText: string, body = {}) {
  busy.value = true
  if (await attempt(() => api.post(`/admin/refunds/${cur.value.refund_id}/${path}`, body), okText)) cur.value = null
  busy.value = false
  await load()
  if (cur.value) await open(cur.value) // 거부되면 바뀐 계좌를 다시 보여준다
}
const done = async () => { if (await ask('송금을 마쳤나요?', `${acc.value.bank_name} ${acc.value.account_no} ${acc.value.holder_name}\n${won(cur.value.refund_amount)}`, '환불 완료')) await act('done', '환불 완료로 처리했습니다.', { deposit_checked: checked.value, account_version: acc.value.version }) }
const none = async () => { if (await ask('입금 내역이 없나요?', '통장에 입금이 없었던 경우에만 사용하세요. 환불 없이 취소로 끝나고 고객에게 알림이 갑니다.', '입금 없음으로 종료', true)) await act('void', '종료했습니다.') }
async function saveAcc() {
  if (!(await attempt(() => api.put(`/admin/refunds/${cur.value.refund_id}/account`, form.value), '저장했습니다.'))) return
  await load()
  await open({ ...cur.value, has_account: 1 })
}
</script>
<template>
  <div class="page">
    <h1>환불 처리</h1>
    <div class="tabs">
      <button :class="{ on: query.status === 'WAIT' }" @click="query.status = 'WAIT'">환불 대기</button>
      <button :class="{ on: query.status === 'DONE' }" @click="query.status = 'DONE'">환불 완료</button>
    </div>
    <DataGrid clickable :rows="rows" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'user_name', name: '고객' }, { key: 'refund_amount', name: '환불 금액', align: 'right' }, { key: 'has_account', name: '환불계좌' }, { key: 'checked', name: '입금 확인' }, { key: 'space_name', name: '공간' }, { key: 'period', name: '이용' }, { key: 'at', name: query.status === 'WAIT' ? '취소일시' : '환불일시' }]" @pick="open">
      <template #refund_amount="{ row }"><b>{{ won(row.refund_amount) }}</b></template>
      <template #has_account="{ row }"><span class="badge" :class="row.has_account ? 'green' : row.refund_status === 'DONE' ? '' : 'amber'">{{ row.has_account ? '입력됨' : row.refund_status === 'DONE' ? '삭제됨' : '미입력' }}</span></template>
      <template #checked="{ row }"><span class="badge" :class="row.confirmed_at ? 'green' : 'red'">{{ row.confirmed_at ? '확인됨' : '통장 확인 필요' }}</span></template>
      <template #period="{ row }"><span class="num">{{ period(row as any) }}</span></template>
      <template #at="{ row }"><span class="num">{{ ymdhm(query.status === 'WAIT' ? row.cancelled_at : row.refunded_at) }}</span></template>
    </DataGrid>
    <Pager v-if="!error" v-model="page" :total="total" :size="size" />

    <Modal v-if="cur" title="환불" @close="cur = null">
      <dl class="kv">
        <dt>고객</dt><dd>{{ cur.user_name }} <span class="num sub">{{ tel(cur.user_phone) }}</span></dd>
        <dt>입금자명</dt><dd>{{ cur.depositor_name }}</dd>
        <dt>결제금액</dt><dd class="num">{{ won(cur.amount) }}</dd>
        <dt>환불 금액</dt><dd class="num"><b>{{ won(cur.refund_amount) }}</b></dd>
        <template v-if="acc"><dt>환불계좌</dt><dd class="num">{{ acc.bank_name }} {{ acc.account_no }} {{ acc.holder_name }}</dd></template>
        <template v-if="cur.refund_status === 'DONE' && !cur.has_account"><dt>환불계좌</dt><dd class="sub">보관 기간(환불 후 30일)이 지나 삭제됨</dd></template>
      </dl>
      <template v-if="cur.refund_status === 'WAIT'">
        <p v-if="!cur.confirmed_at" class="warn">직원이 입금을 확인한 적이 없는 주문입니다. 통장에 입금이 있는지 먼저 확인해 주세요.</p>
        <label v-if="!cur.confirmed_at" class="ck"><input v-model="checked" type="checkbox" />통장에서 {{ cur.depositor_name }} 이름의 {{ won(cur.amount) }} 입금을 확인했습니다</label>
        <p v-if="!cur.has_account && !edit" class="sub">고객이 아직 환불계좌를 입력하지 않았습니다.</p>
        <form v-if="edit" class="card stack" @submit.prevent="saveAcc"><p class="sub small">저장하면 고객에게 알림이 가고, 변경 전·후가 작업 이력에 남습니다.</p><AccountFields v-model="form" /><button class="btn main">계좌 저장</button></form>
        <div class="row end">
          <button v-if="!cur.confirmed_at" class="btn danger" :disabled="busy" @click="none">입금 없음</button>
          <button v-if="!edit" class="btn" @click="edit = true">계좌 직접 입력</button>
          <button class="btn main" :disabled="busy || !acc || (!cur.confirmed_at && !checked)" @click="done">환불 완료</button>
        </div>
      </template>
    </Modal>
  </div>
</template>
