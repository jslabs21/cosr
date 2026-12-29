<script setup lang="ts">
import { computed, ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import Modal from '../../components/Modal.vue'
import Pager from '../../components/Pager.vue'
import State from '../../components/State.vue'
import { api } from '../../lib/api'
import { period, won, ymdhm } from '../../lib/format'
import { useList } from '../../lib/list'
import { ask, attempt, latestOnly } from '../../lib/ui'
/** MG-12 입금내역(공기계): 공기계가 보낸 은행 알림을 주문에 연결하거나 무시한다 */
const TABS = [['OPEN', '확인 필요'], ['LINKED', '연결됨'], ['NEW', '수집'], ['IGNORED', '무시·출금']]
const query = ref({ state: 'OPEN' })
const { rows, total, size, page, loading, error, load } = useList('/admin/bank-deposits', query)
const cur = ref<any>(null), list = ref<any[]>([]), finding = ref(false), q = ref(''), order = ref<any>(null), amount = ref(0), note = ref(''), busy = ref(false)
const latest = latestOnly()
const STATUS: Record<string, [string, string]> = { AUTO: ['자동 연결', 'green'], MANUAL: ['직원 연결', 'green'], SUGGEST: ['추천', 'blue'], UNMATCHED: ['미매칭', 'amber'], IGNORED: ['무시', ''], NEW: ['저장만', ''] }
const canLink = computed(() => cur.value && !['AUTO', 'MANUAL'].includes(cur.value.match_status) && cur.value.direction !== 'OUT')
const waiting = computed(() => ['PENDING', 'CLAIMED'].includes(order.value?.status))
const dead = computed(() => order.value?.res_status === 'CANCELLED' && ['EXPIRED', 'CANCELLED'].includes(order.value.status))
const maxRefund = computed(() => Math.max(order.value?.amount ?? 0, cur.value?.amount ?? 0))

async function find() {
  const id = cur.value.deposit_id
  finding.value = true
  await latest(() => api.get(`/admin/bank-deposits/${id}/candidates`, { q: q.value }), (r) => { if (cur.value?.deposit_id === id) list.value = r.list })
  finding.value = false
}
async function open(r: any) {
  cur.value = r
  list.value = []
  order.value = null
  q.value = ''
  note.value = ''
  if (canLink.value) await find()
}
function choose(o: any) { order.value = o; amount.value = cur.value.amount ?? o.amount }
async function act(path: string, body: unknown, okText: string) {
  busy.value = true
  if (await attempt(() => api.post(`/admin/bank-deposits/${cur.value.deposit_id}/${path}`, body), okText)) cur.value = null
  busy.value = false
  await load()
}
async function link() {
  const o = order.value, d = cur.value, same = d.amount === o.amount
  const what = waiting.value && o.res_status !== 'CANCELLED' ? '예약을 확정합니다.' : dead.value ? `${won(amount.value)}을 환불 대기로 등록합니다.` : '입금만 기록하고 예약은 바꾸지 않습니다.'
  const warn = same ? '' : `\n입금액(${d.amount ? won(d.amount) : '읽지 못함'})과 신청 금액(${won(o.amount)})이 다릅니다. 통장에서 입금을 확인했나요?`
  if (!(await ask('이 신청에 연결할까요?', `${o.user_name}, ${won(o.amount)}, ${o.space_name}\n${what}${warn}`, '연결', !same))) return
  await act('link', { order_id: o.order_id, amount_ok: !same, refund_amount: dead.value ? amount.value : undefined, note: note.value }, '연결했습니다.')
}
const ignore = async () => { if (await ask('이 입금을 무시할까요?', '예약과 상관없는 입금이거나 나눠 낸 입금의 나머지일 때 사용합니다.', '무시')) await act('ignore', { note: note.value }, '무시로 옮겼습니다.') }
</script>
<template>
  <div class="page">
    <div class="row between"><h1>입금내역(공기계)</h1><button class="btn" @click="load">새로고침</button></div>
    <div class="tabs"><button v-for="[k, n] in TABS" :key="k" :class="{ on: query.state === k }" @click="query.state = k">{{ n }}</button></div>
    <DataGrid clickable :rows="rows" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'posted_at', name: '알림일시' }, { key: 'depositor_name', name: '입금자명' }, { key: 'amount', name: '금액', align: 'right' }, { key: 'match_status', name: '상태' }, { key: 'order', name: '신청' }, { key: 'note', name: '사유·메모' }]" @pick="open">
      <template #posted_at="{ row }"><span class="num">{{ ymdhm(row.posted_at) }}</span></template>
      <template #amount="{ row }"><b>{{ won(row.amount) }}</b></template>
      <template #match_status="{ row }"><span class="badge" :class="STATUS[row.match_status][1]">{{ row.direction === 'OUT' ? '출금' : row.match_status === 'UNMATCHED' && row.direction === 'UNKNOWN' ? '읽지 못함' : STATUS[row.match_status][0] }}</span></template>
      <template #order="{ row }">{{ row.order_id ?? row.suggest_order_id ? `${row.order_id ?? row.suggest_order_id} ${row.user_name}` : '-' }}</template>
    </DataGrid>
    <Pager v-if="!error" v-model="page" :total="total" :size="size" />

    <Modal v-if="cur" title="입금내역" @close="cur = null">
      <dl class="kv">
        <dt>알림일시</dt><dd class="num">{{ ymdhm(cur.posted_at) }} <span class="sub">{{ cur.device_name }}</span></dd>
        <dt>입금자명</dt><dd>{{ cur.depositor_name ?? '-' }}</dd>
        <dt>금액</dt><dd class="num"><b>{{ won(cur.amount) }}</b></dd>
        <dt>원문</dt><dd class="raw">{{ cur.raw_text ?? (cur.has_raw ? '최종관리자만 볼 수 있음' : '보관 기간(90일)이 지나 삭제됨') }}</dd>
        <dt>사유·메모</dt><dd>{{ cur.note ?? '-' }}</dd>
        <template v-if="cur.order_id"><dt>연결된 신청</dt><dd>{{ cur.order_id }} {{ cur.user_name }} (입금자명 {{ cur.order_depositor }})</dd></template>
        <template v-if="cur.handled_at"><dt>처리</dt><dd class="num">{{ ymdhm(cur.handled_at) }} {{ cur.handler ?? '자동' }}</dd></template>
      </dl>
      <template v-if="canLink">
        <h2>연결할 신청</h2>
        <form class="row" @submit.prevent="find"><input v-model="q" class="q" placeholder="고객명, 입금자명, 전화번호" aria-label="신청 검색" /><button class="btn">찾기</button></form>
        <p class="sub small">검색어가 없으면 금액이 같은 신청을 보여 줍니다.</p>
        <ul v-if="list.length" class="pick">
          <li v-for="o in list" :key="o.order_id"><label>
            <input type="radio" name="order" :checked="order?.order_id === o.order_id" @change="choose(o)" />
            <span><b>{{ o.depositor_name }}</b> {{ won(o.amount) }} <State :o="o" /> <span v-if="o.order_id === cur.suggest_order_id" class="badge blue">추천</span><br /><span class="sub small">{{ o.user_name }}, {{ o.space_name }}, {{ period(o) }}</span></span>
          </label></li>
        </ul>
        <p v-else class="sub">{{ finding ? '불러오는 중' : 'NO DATA' }}</p>
        <label v-if="order && dead" class="f">환불 금액(원)<small>취소된 신청이라 예약을 되살리지 않고 환불 대기로 등록합니다. 최대 {{ won(maxRefund) }}</small><input v-model.number="amount" type="number" min="1" :max="maxRefund" /></label>
        <label class="f">메모<input v-model="note" maxlength="200" placeholder="나눠 낸 입금이면 어느 신청인지 적어 주세요" /></label>
        <div class="row end">
          <button v-if="cur.match_status !== 'IGNORED'" class="btn" :disabled="busy" @click="ignore">무시</button>
          <button class="btn main" :disabled="busy || !order || (dead && !(amount >= 1 && amount <= maxRefund))" @click="link">{{ dead ? '연결하고 환불 등록' : waiting ? '연결하고 입금 확인' : '연결' }}</button>
        </div>
      </template>
    </Modal>
  </div>
</template>
<style scoped>
.raw { white-space: pre-wrap; overflow-wrap: anywhere; }
.q { flex: 1; min-width: 0; }
.pick { display: grid; gap: 8px; max-height: 260px; margin: 0; padding: 0; overflow-y: auto; list-style: none; }
.pick label { display: flex; gap: 12px; align-items: flex-start; padding: 12px; border: 1px solid var(--line); border-radius: var(--r); cursor: pointer; }
.pick label:has(:checked) { border-color: var(--main); background: var(--soft); }
.pick input { width: auto; margin-top: 4px; }
</style>
