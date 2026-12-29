<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import AccountFields from '../components/AccountFields.vue'
import Modal from '../components/Modal.vue'
import State from '../components/State.vue'
import Wait from '../components/Wait.vue'
import { api } from '../lib/api'
import { period, won, ymdhm } from '../lib/format'
import { useLoad } from '../lib/list'
import { ask, attempt, toast } from '../lib/ui'

const route = useRoute(), id = route.params.id
const d = ref<any>()
const form = ref<'' | 'cancel' | 'account'>(''), busy = ref(false)
const acc = ref({ bank_name: '', account_no: '', holder_name: '' })
const { error, load } = useLoad(() => api.get(`/my/orders/${id}`), (r) => { d.value = r })

async function act(fn: () => Promise<unknown>, okText: string) {
  busy.value = true
  if (await attempt(fn, okText)) form.value = ''
  busy.value = false
  await load()
}
async function claim() {
  if (await ask('입금하셨나요?', `${won(d.value.order.amount)}을 입금한 뒤에 눌러 주세요. 직원이 통장을 확인하면 확정됩니다.`, '입금했어요'))
    await act(() => api.post(`/my/orders/${id}/claim`), '직원에게 입금 확인을 요청했습니다.')
}
async function cancel() {
  if (d.value.cancel.refund) { form.value = 'cancel'; return }
  if (await ask('취소할까요?', d.value.cancel.note, '취소하기', true)) await act(() => api.post(`/my/orders/${id}/cancel`, { expect_refund: false }), '취소했습니다.')
}
const submit = () => form.value === 'cancel'
  ? act(() => api.post(`/my/orders/${id}/cancel`, { expect_refund: true, ...acc.value }), '취소했습니다. 환불은 직원이 확인 후 보내 드립니다.')
  : act(() => api.put(`/my/orders/${id}/refund-account`, acc.value), '환불계좌를 저장했습니다.')
const copy = () => navigator.clipboard.writeText(d.value.bank.account).then(() => toast('계좌번호를 복사했습니다.'), () => toast('복사하지 못했습니다. 직접 입력해 주세요.', true))
</script>

<template>
  <div v-if="error || !d" class="page narrow"><Wait :error="error" :rows="[32, 280, 240]" @retry="load" /></div>
  <div v-else class="page narrow">
    <div class="row between"><h1>{{ d.order.space_name }}</h1><State :o="d.order" /></div>

    <section v-if="d.order.status === 'PENDING'" class="card stack pay">
      <h2>아래 계좌로 입금해 주세요</h2>
      <p class="amount num">{{ won(d.order.amount) }}</p>
      <dl class="kv">
        <dt>입금 계좌</dt><dd>{{ d.bank.name }} <span class="num">{{ d.bank.account }}</span> <button class="btn sm" @click="copy">복사</button></dd>
        <dt>예금주</dt><dd>{{ d.bank.holder }}</dd>
        <dt>입금자명</dt><dd>{{ d.order.depositor_name }}</dd>
        <dt>입금기한</dt><dd class="num due">{{ ymdhm(d.order.due_at) }}까지</dd>
      </dl>
      <button class="btn main wide" :disabled="busy" @click="claim">입금했어요</button>
      <p class="sub small">기한 안에 "입금했어요"를 누르지 않으면 자동으로 취소됩니다.</p>
    </section>
    <p v-else-if="d.order.status === 'CLAIMED' && d.order.res_status !== 'CANCELLED'" class="warn">직원이 입금을 확인하고 있습니다. 확인되면 알림으로 알려 드립니다. 자동으로 취소되지 않습니다.</p>
    <p v-else-if="d.order.status === 'EXPIRED'" class="warn">입금기한이 지나 자동 취소되었습니다. 이미 입금하셨다면 직원에게 문의해 주세요.</p>
    <section v-else-if="d.order.status === 'REFUND_WAIT'" class="card stack">
      <h2>환불 대기</h2>
      <p><b class="num">{{ won(d.order.refund_amount) }}</b>을 환불할 예정입니다.{{ d.order.has_account ? '' : ' 받을 계좌를 입력해 주세요.' }}</p>
      <button class="btn" :class="{ main: !d.order.has_account }" @click="form = 'account'">{{ d.order.has_account ? '환불계좌 바꾸기' : '환불계좌 입력' }}</button>
    </section>
    <p v-else-if="d.order.status === 'REFUNDED'" class="warn">{{ ymdhm(d.order.refunded_at) }}에 {{ won(d.order.refund_amount) }}을 환불했습니다.</p>

    <section class="card stack">
      <dl class="kv">
        <dt>{{ d.order.order_type === 'PASS' ? '이용 기간' : '이용 시간' }}</dt><dd class="num">{{ period(d.order) }}</dd>
        <template v-if="d.order.product_name"><dt>상품</dt><dd>{{ d.order.product_name }}</dd></template>
        <dt>정가</dt><dd class="num">{{ won(d.order.list_amount) }}</dd>
        <template v-if="d.order.discount_amount"><dt>할인</dt><dd class="num">-{{ won(d.order.discount_amount) }}</dd></template>
        <dt>결제금액</dt><dd class="num">{{ won(d.order.amount) }}</dd>
        <dt>신청일시</dt><dd class="num">{{ ymdhm(d.order.created_at) }}</dd>
        <template v-if="d.order.cancelled_at"><dt>취소일시</dt><dd class="num">{{ ymdhm(d.order.cancelled_at) }}</dd></template>
      </dl>
      <p v-if="d.cancel.note" class="sub small">{{ d.cancel.note }}</p>
      <div class="row between">
        <RouterLink class="btn" :to="d.order.order_type === 'PASS' ? '/my/passes' : '/my/bookings'">목록</RouterLink>
        <button v-if="d.cancel.can" class="btn danger" :disabled="busy" @click="cancel">{{ d.order.order_type === 'PASS' ? '신청 취소' : '예약 취소' }}</button>
      </div>
    </section>

    <Modal v-if="form" :title="form === 'cancel' ? '취소하고 환불받기' : '환불계좌'" @close="form = ''">
      <form class="stack" @submit.prevent="submit">
        <p v-if="form === 'cancel'">{{ d.cancel.note }} <b class="num">{{ won(d.order.amount) }}</b>을 받을 계좌를 입력해 주세요.</p>
        <AccountFields v-model="acc" />
        <button class="btn wide" :class="form === 'cancel' ? 'danger' : 'main'" :disabled="busy">{{ form === 'cancel' ? '취소하고 환불 요청' : '저장' }}</button>
      </form>
    </Modal>
  </div>
</template>
<style scoped>
.pay { border-color: var(--main); } .amount { font-size: 30px; font-weight: 700; letter-spacing: -.02em; } .due { color: var(--red); }
</style>
