<script setup lang="ts">
import { ref } from 'vue'
import { api } from '../lib/api'
import { period, tel, won, ymdhm } from '../lib/format'
import { ask, attempt } from '../lib/ui'
import Modal from './Modal.vue'
import State from './State.vue'

/** 주문 상세: 입금 확인, 취소, 환불 등록 */
const p = defineProps<{ id: number }>()
const emit = defineEmits<{ close: []; changed: [] }>()
const o = ref<any>(), amount = ref(0), mode = ref<'' | 'cancel' | 'refund'>(''), busy = ref(false)
const load = () => attempt(async () => {
  const r = await api.get(`/admin/orders/${p.id}`)
  o.value = r.order
  amount.value = r.refund_default ? r.order.amount : 0
})
void load()
async function act(fn: () => Promise<unknown>, okText: string) {
  busy.value = true
  await attempt(fn, okText)
  busy.value = false
  mode.value = ''
  await load()
  emit('changed')
}
async function confirmPay() {
  if (await ask('입금을 확인했나요?', `입금자명 ${o.value.depositor_name}, ${won(o.value.amount)}\n통장 내역과 같은지 확인해 주세요.`, '입금 확인')) await act(() => api.post(`/admin/orders/${p.id}/confirm`), o.value.res_status === 'CANCELLED' ? '입금을 기록했습니다.' : '확정했습니다.')
}
async function noDeposit() {
  if (await ask('입금이 없었나요?', '통장에 입금 내역이 없을 때만 사용하세요. 취소로 마칩니다.', '입금 없음', true)) await act(() => api.post(`/admin/orders/${p.id}/no-deposit`), '입금 없음으로 마쳤습니다.')
}
const submit = () => mode.value === 'cancel'
  ? act(() => api.post(`/admin/orders/${p.id}/cancel`, { refund_amount: amount.value }), '취소했습니다.')
  : act(() => api.post(`/admin/orders/${p.id}/refund`, { refund_amount: amount.value }), '환불 대기로 등록했습니다.')
</script>

<template>
  <Modal :title="`주문 ${id}`" @close="emit('close')">
    <template v-if="o">
      <dl class="kv">
        <dt>상태</dt><dd><State :o="o" /></dd>
        <dt>고객</dt><dd>{{ o.user_name }} <span class="num sub">{{ tel(o.user_phone) }}</span></dd>
        <dt>공간</dt><dd>{{ o.space_name }}<template v-if="o.product_name"> ({{ o.product_name }})</template></dd>
        <dt>이용</dt><dd class="num">{{ period(o) }}</dd>
        <dt>입금자명</dt><dd>{{ o.depositor_name }}</dd>
        <dt>금액</dt><dd class="num">{{ won(o.amount) }}<span v-if="o.discount_amount" class="sub"> (정가 {{ won(o.list_amount) }}, 할인 {{ won(o.discount_amount) }})</span></dd>
        <dt>신청</dt><dd class="num">{{ ymdhm(o.created_at) }}</dd>
        <template v-if="o.status === 'PENDING'"><dt>입금기한</dt><dd class="num">{{ ymdhm(o.due_at) }}</dd></template>
        <template v-if="o.claimed_at"><dt>입금했어요</dt><dd class="num">{{ ymdhm(o.claimed_at) }}</dd></template>
        <template v-if="o.confirmed_at"><dt>입금 확인</dt><dd class="num">{{ ymdhm(o.confirmed_at) }}{{ o.confirm_method === 'AUTO' ? ' (공기계 자동 확정)' : '' }}</dd></template>
        <template v-if="o.cancelled_at"><dt>취소</dt><dd class="num">{{ ymdhm(o.cancelled_at) }} ({{ ({ CUSTOMER: '고객', EXPIRED: '기한초과', ADMIN: '관리자' } as any)[o.cancel_reason] }})</dd></template>
        <template v-if="o.refund_id"><dt>환불</dt><dd class="num">{{ won(o.refund_amount) }} {{ o.refund_status === 'DONE' ? '완료' : '대기' }}</dd></template>
      </dl>

      <p v-if="o.status === 'CLAIMED' && o.res_status === 'CANCELLED'" class="warn">고객이 환불 없이 취소했습니다. 통장에 입금이 있으면 입금 확인을, 없으면 입금 없음을 눌러 주세요.</p>
      <form v-if="mode" class="card stack" @submit.prevent="submit">
        <label class="f">환불 금액(원)
          <small v-if="mode === 'cancel'">0이면 환불 없이 취소합니다. 최대 {{ won(o.amount) }}</small>
          <small v-else>자동취소된 뒤 입금이 들어온 경우 등에 사용합니다. 최대 {{ won(o.amount) }}</small>
          <input v-model.number="amount" type="number" :min="mode === 'refund' ? 1 : 0" :max="o.status === 'PENDING' ? 0 : o.amount" required /></label>
        <div class="row end"><button type="button" class="btn" @click="mode = ''">닫기</button><button class="btn danger" :disabled="busy">{{ mode === 'cancel' ? '취소 처리' : '환불 등록' }}</button></div>
      </form>
      <div v-else class="row end">
        <button v-if="o.res_status === 'CANCELLED' && ['EXPIRED', 'CANCELLED', 'PAID'].includes(o.status) && o.amount > 0" class="btn" @click="mode = 'refund'; amount = o.amount">환불 등록</button>
        <button v-if="o.res_status !== 'CANCELLED'" class="btn danger" @click="mode = 'cancel'">취소</button>
        <button v-if="o.status === 'CLAIMED' && o.res_status === 'CANCELLED'" class="btn danger" :disabled="busy" @click="noDeposit">입금 없음</button>
        <button v-if="['PENDING', 'CLAIMED'].includes(o.status)" class="btn main" :disabled="busy" @click="confirmPay">입금 확인</button>
      </div>
    </template>
  </Modal>
</template>
