<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DateNav from '../components/DateNav.vue'
import Modal from '../components/Modal.vue'
import Photo from '../components/Photo.vue'
import Price, { type PriceInfo } from '../components/Price.vue'
import PromoLine from '../components/PromoLine.vue'
import Wait from '../components/Wait.vue'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { pickDay, won } from '../lib/format'
import { useLoad } from '../lib/list'
import { attempt } from '../lib/ui'

interface Seat { space_id: number; name: string; capacity: number; description: string | null; image_path: string | null; grade_id: number; grade_name: string; product_id: number; product_name: string; price: PriceInfo; taken: number }
const auth = useAuth(), router = useRouter(), route = useRoute()
const start = ref(pickDay(route.query.start)), months = ref(Number(route.query.months) || 1), busy = ref(false)
const d = ref<{ start: string; end: string; months: number; terms: number[]; promo: { name: string; end_date: string | null } | null; list: Seat[] }>()
const sel = ref<Seat | null>(null), depositor = ref(auth.user?.name ?? '')
const { loading, error, load } = useLoad(() => api.get('/seats', { start: start.value, months: months.value }), (r) => { d.value = r; months.value = r.months })
// 로그인하고 돌아와도 고른 기간과 시작일이 남도록 주소에 적는다
watch([start, months], () => { void router.replace({ query: { start: start.value, months: months.value } }); void load() })
/** 등급에 등록된 사진. 없으면 개인실만 기본 사진을 쓰고 나머지는 사진 없이 보여준다 */
const photo = (g: Seat[]) => g.find((s) => s.image_path)?.image_path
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
    <div v-if="d" class="card row between cond">
      <div class="row"><b>기간</b>
        <button v-for="t in d.terms" :key="t" class="btn sm" :class="{ main: t === months }" :aria-pressed="t === months" @click="months = t">{{ term(t) }}</button>
      </div>
      <div class="row"><b>시작일</b><DateNav v-model="start" /></div>
      <p class="num">{{ d.start }} ~ {{ d.end }} 이용</p>
    </div>
    <PromoLine :promo="d?.promo" />
    <Wait v-if="error || !d" :error="error" :rows="[80, 240, 240]" @retry="load" />
    <p v-else-if="!d.list.length" class="card sub none">NO DATA</p>
    <section v-for="g in error ? [] : groups" :key="g[0].grade_id" class="card grade" :class="{ one: !photo(g) && g[0].capacity < 2 }">
      <div v-if="photo(g) || g[0].capacity > 1" class="ph"><Photo :path="photo(g)" fallback="/img/office.webp" :alt="g[0].grade_name" /></div>
      <div class="stack">
        <div class="row between">
          <h2>{{ g[0].grade_name }}<small class="sub">남은 자리 {{ g.filter((s) => !s.taken).length }}개</small></h2>
          <Price :p="g[0].price" :unit="term(d!.months)" />
        </div>
        <div class="seats" :inert="loading">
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
.grade.one { grid-template-columns: minmax(0, 1fr); } h2 small { margin-left: 8px; font-size: 14px; font-weight: 400; letter-spacing: 0; }
.ph { align-self: start; aspect-ratio: 4 / 3; overflow: hidden; border-radius: var(--r); }
.none { padding: 44px 16px; text-align: center; }
.seats { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; }
.seats button { display: grid; gap: 4px; padding: 12px; text-align: left; border: 1px solid var(--field); border-radius: var(--r); background: #fff; cursor: pointer; }
.seats button:hover:enabled { border-color: var(--main); background: var(--soft); }
.seats button:disabled { background: var(--off); border-color: transparent; color: var(--off-ink); cursor: default; }
.total { font-size: 20px; font-weight: 700; }
@media (max-width: 760px) { .grade { grid-template-columns: minmax(0, 1fr); } .ph { aspect-ratio: 16 / 9; } }
</style>
