<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DateNav from '../components/DateNav.vue'
import Modal from '../components/Modal.vue'
import Photo from '../components/Photo.vue'
import Price, { type PriceInfo } from '../components/Price.vue'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { todayKst, won } from '../lib/format'
import { attempt, latestOnly } from '../lib/ui'

interface Seat { space_id: number; name: string; capacity: number; description: string | null; image_path: string | null; grade_id: number; grade_name: string; product_id: number; product_name: string; price: PriceInfo; taken: number }
const auth = useAuth(), router = useRouter(), route = useRoute()
const start = ref(todayKst()), months = ref(1), busy = ref(false)
const d = ref<{ start: string; end: string; months: number; terms: number[]; promo: { name: string; discount_rate: number } | null; list: Seat[] }>()
const sel = ref<Seat | null>(null), depositor = ref(auth.user?.name ?? '')
const latest = latestOnly()
const load = () => latest(() => api.get('/seats', { start: start.value, months: months.value }), (r) => { d.value = r; months.value = r.months })
watch([start, months], load)
void load()
const groups = computed(() => {
  const m = new Map<number, Seat[]>()
  for (const s of d.value?.list ?? []) m.set(s.grade_id, [...(m.get(s.grade_id) ?? []), s])
  return [...m.values()]
})
const term = (m: number) => (m % 12 === 0 ? `${m / 12}년` : `${m}개월`)
function choose(s: Seat) {
  if (!auth.user) return router.push({ path: '/login', query: { next: route.fullPath } })
  sel.value = s
}
async function submit() {
  busy.value = true
  let id = 0
  const ok = await attempt(async () => {
    id = (await api.post<{ order_id: number }>('/my/passes', { space_id: sel.value!.space_id, product_id: sel.value!.product_id, start_date: d.value!.start, depositor_name: depositor.value })).order_id
  })
  busy.value = false
  if (ok) await router.push(`/orders/${id}`)
  else { sel.value = null; await load() }
}
</script>

<template>
  <div class="page">
    <h1>월 이용권</h1>
    <div v-if="d" class="card row between">
      <div class="row"><b>기간</b>
        <button v-for="t in d.terms" :key="t" class="btn sm" :class="{ main: t === months }" :aria-pressed="t === months" @click="months = t">{{ term(t) }}</button>
      </div>
      <div class="row"><b>시작일</b><DateNav v-model="start" /></div>
      <p class="num">{{ d.start }} ~ {{ d.end }} 이용</p>
    </div>
    <p v-if="d && !d.list.length" class="card sub">NO DATA</p>
    <section v-for="g in groups" :key="g[0].grade_id" class="card grade">
      <div class="ph"><Photo :path="g.find((s) => s.image_path)?.image_path" :fallback="g[0].capacity > 1 ? '/img/office.webp' : '/img/lounge.webp'" :alt="g[0].grade_name" /></div>
      <div class="stack">
        <div class="row between">
          <h2>{{ g[0].grade_name }}</h2>
          <Price :p="g[0].price" :unit="term(d!.months)" />
        </div>
        <p v-if="d!.promo"><span class="badge green">{{ d!.promo.name }} 적용가</span></p>
        <div class="seats">
          <button v-for="s in g" :key="s.space_id" :disabled="!!s.taken" @click="choose(s)">
            <b>{{ s.name }}</b><small>{{ s.taken ? '이용 중' : s.description || `${s.capacity}인` }}</small>
          </button>
        </div>
      </div>
    </section>

    <Modal v-if="sel && d" title="월 이용권 신청" @close="sel = null">
      <form class="stack" @submit.prevent="submit">
        <dl class="kv">
          <dt>자리</dt><dd>{{ sel.name }} ({{ sel.grade_name }})</dd>
          <dt>이용 기간</dt><dd class="num">{{ d.start }} ~ {{ d.end }}</dd>
          <template v-if="sel.price.discount"><dt>정가</dt><dd class="num">{{ won(sel.price.list) }}</dd><dt>할인</dt><dd class="num">-{{ won(sel.price.discount) }}</dd></template>
          <dt>입금할 금액</dt><dd class="num total">{{ won(sel.price.amount) }}</dd>
        </dl>
        <label class="f">입금자명<small>통장에 찍히는 이름과 같아야 확인이 빠릅니다.</small><input v-model="depositor" maxlength="30" required /></label>
        <p class="warn">입금이 확인된 뒤의 중도 해지는 직원에게 문의해 주세요. 회의실 이용료는 포함되지 않습니다.</p>
        <button class="btn main wide" :disabled="busy">신청하기</button>
      </form>
    </Modal>
  </div>
</template>

<style scoped>
.grade { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 20px; }
.ph { aspect-ratio: 4 / 3; overflow: hidden; border-radius: 10px; }
.seats { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; }
.seats button { display: grid; gap: 2px; padding: 12px; text-align: left; border: 1px solid #b9c4bb; border-radius: 8px; background: #fff; cursor: pointer; }
.seats button:hover:enabled { border-color: var(--main); background: var(--soft); }
.seats button:disabled { background: #f0f1ee; border-color: transparent; color: #878f8a; cursor: default; }
.total { font-size: 20px; font-weight: 700; }
@media (max-width: 760px) { .grade { grid-template-columns: minmax(0, 1fr); } .ph { aspect-ratio: 16 / 9; } }
</style>
