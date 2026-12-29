<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DateNav from '../components/DateNav.vue'
import Photo from '../components/Photo.vue'
import Price, { type PriceInfo } from '../components/Price.vue'
import PromoLine from '../components/PromoLine.vue'
import Wait from '../components/Wait.vue'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { pickDay, won, ymd } from '../lib/format'
import { useLoad } from '../lib/list'
import { attempt, toast } from '../lib/ui'

interface Hour { hour: number; state: 'FREE' | 'BOOKED' | 'CLOSED' | 'PAST'; day_ok: boolean }
const route = useRoute(), router = useRouter(), auth = useAuth()
const date = ref(pickDay(route.query.date))
const d = ref<{ room: { space_id: number; name: string; capacity: number; description: string | null; image_path: string | null; hour: PriceInfo; day: PriceInfo | null }; hours: Hour[]; refund_limit_hours: number; promo: { name: string; discount_rate: number; end_date: string | null } | null }>()
const mode = ref<'HOUR' | 'DAY'>('HOUR')
const from = ref<number | null>(null), to = ref<number | null>(null) // 시작 칸과 마지막 칸
const depositor = ref(auth.user?.name ?? ''), busy = ref(false)

const clear = () => { from.value = to.value = null }
/** 고른 내용을 주소에 남긴다. 로그인하고 돌아오거나 새로고침해도 그대로 고른다 (h 시작 시각, n 시간 수, t=day 1일권) */
const picked = () => ({ date: date.value, ...(from.value === null ? {} : { h: from.value, ...(mode.value === 'DAY' ? { t: 'day' } : hours.value > 1 ? { n: hours.value } : {}) }) })
const keep = () => void router.replace({ query: picked() })

const hh = (h: number) => `${String(h).padStart(2, '0')}:00`
const free = (h: number) => d.value?.hours[h].state === 'FREE'
/** 1일권은 시작부터 자정까지 예약이 없어야 한다. 운영 종료 뒤의 칸은 서버가 판단 */
const dayStart = (h: number) => free(h) && !!d.value?.hours[h].day_ok && d.value.hours.slice(h).every((x) => x.state !== 'BOOKED')
const anyDay = computed(() => d.value?.hours.some((x) => dayStart(x.hour)) ?? false)
const can = (h: number) => (mode.value === 'DAY' ? dayStart(h) : free(h))
const on = (h: number) => from.value !== null && h >= from.value && h <= (mode.value === 'DAY' ? 23 : to.value!)

function pick(h: number) {
  if (mode.value === 'DAY' || from.value === null || from.value !== to.value || h < from.value) { from.value = to.value = h; return }
  if (h === from.value) return clear()
  for (let i = from.value; i <= h; i++) if (!free(i)) { from.value = to.value = h; return toast('중간에 예약할 수 없는 시간이 있어 새로 선택했습니다.') }
  to.value = h
}

const click = (h: number) => { pick(h); keep() }
function setMode(m: 'HOUR' | 'DAY') {
  if (m === mode.value) return
  mode.value = m
  clear()
  keep()
}

// 주소에 고른 시간이 있으면 처음 조회한 뒤 그대로 골라 둔다. 주소의 날짜를 쓸 수 없으면 시간도 쓰지 않는다
const int = (v: unknown, min: number, max: number) => (typeof v === 'string' && /^\d{1,2}$/.test(v) && +v >= min && +v <= max ? +v : null)
const h0 = int(route.query.h, 0, 23)
let want = h0 === null ? null : { h: h0, n: int(route.query.n, 1, 24 - h0) ?? 1, day: route.query.t === 'day' }
if (route.query.date !== undefined && route.query.date !== date.value) {
  want = null
  toast('선택한 날짜는 예약할 수 없어 오늘 날짜로 바꿨습니다. 시간을 다시 선택해 주세요.', true)
}
const { loading, error, load } = useLoad(() => api.get(`/rooms/${route.params.id}`, { date: date.value }), (r) => {
  d.value = r
  if (!want) return
  const { h, n, day } = want
  want = null
  if (day ? r.room.day && dayStart(h) : r.hours.slice(h, h + n).every((x: Hour) => x.state === 'FREE')) {
    mode.value = day ? 'DAY' : 'HOUR'
    from.value = h
    to.value = day ? h : h + n - 1
  } else toast('고른 시간은 이제 예약할 수 없습니다. 다른 시간을 선택해 주세요.', true)
})
watch(date, () => { want = null; clear(); keep(); void load() })

// 휴대폰: 예약 내용이 화면 밖에 있는 동안 고른 시간과 금액을 아래에 붙여 보여준다
const form = ref<HTMLElement>(), seen = ref(true)
let io: IntersectionObserver | undefined
watch(form, (el) => {
  io?.disconnect()
  if (el) (io = new IntersectionObserver(([e]) => { seen.value = e.isIntersecting }, { rootMargin: '0px 0px -120px' })).observe(el)
})
const toForm = async () => { await nextTick(); form.value?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }) }

/** 지난 시간은 숨긴다 */
const shown = computed(() => d.value?.hours.filter((h) => h.state !== 'PAST') ?? [])
const hours = computed(() => (from.value === null ? 0 : to.value! - from.value + 1))
const price = computed<PriceInfo | null>(() => {
  const r = d.value?.room
  if (!r || from.value === null) return null
  if (mode.value === 'DAY') return r.day
  const list = r.hour.list * hours.value, discount = Math.floor((list * (d.value!.promo?.discount_rate ?? 0)) / 100)
  return { list, discount, amount: list - discount }
})
const dayCheaper = computed(() => mode.value === 'HOUR' && !!price.value && !!d.value?.room.day && price.value.list > d.value.room.day.list && dayStart(from.value!))
const noRefund = computed(() => from.value !== null && new Date(`${date.value}T${hh(from.value)}:00+09:00`).getTime() - Date.now() < d.value!.refund_limit_hours * 3600_000)

async function submit() {
  if (!auth.user) return router.push({ path: '/login', query: { next: router.resolve({ query: picked() }).fullPath } })
  busy.value = true
  let id = 0
  const ok = await attempt(async () => {
    id = (await api.post<{ order_id: number }>('/my/bookings', {
      space_id: d.value!.room.space_id, date: date.value, start_hour: from.value, hours: hours.value, price_type: mode.value, depositor_name: depositor.value,
    })).order_id
  })
  busy.value = false
  if (ok) await router.push(`/orders/${id}`)
  else { clear(); await load() }
}
</script>

<template>
  <div v-if="error || !d" class="page"><Wait :error="error" :rows="[140, 360]" @retry="load" /></div>
  <div v-else class="page">
    <div class="head" :class="{ one: !d.room.image_path }">
      <div v-if="d.room.image_path" class="ph"><Photo :path="d.room.image_path" :alt="d.room.name" /></div>
      <div class="stack">
        <h1>{{ d.room.name }}</h1>
        <p class="sub">최대 {{ d.room.capacity }}명<template v-if="d.room.description">, {{ d.room.description }}</template></p>
        <dl class="kv"><dt>시간제</dt><dd><Price :p="d.room.hour" unit="1시간" /></dd>
          <template v-if="d.room.day"><dt>1일권</dt><dd><Price :p="d.room.day" unit="자정까지" /></dd></template></dl>
        <PromoLine :promo="d.promo" />
      </div>
    </div>

    <div class="main2">
      <section class="card stack">
        <div class="row between"><h2>시간 선택</h2><DateNav v-model="date" /></div>
        <div v-if="d.room.day" class="tabs">
          <button :class="{ on: mode === 'HOUR' }" @click="setMode('HOUR')">시간제</button>
          <button v-if="anyDay" :class="{ on: mode === 'DAY' }" @click="setMode('DAY')">1일권</button>
        </div>
        <p class="sub small">{{ mode === 'DAY' ? '시작 시각을 누르면 그날 자정까지 예약됩니다.' : '시작 시간을 누르고, 더 쓰려면 마지막 시간을 한 번 더 누르세요.' }}</p>
        <div class="hours" :inert="loading">
          <button v-for="h in shown" :key="h.hour" type="button" :disabled="!can(h.hour)" :aria-pressed="on(h.hour)" :class="{ on: on(h.hour), booked: h.state === 'BOOKED' }" @click="click(h.hour)">
            {{ hh(h.hour) }}<small v-if="h.state === 'BOOKED'">예약됨</small><small v-else-if="h.state === 'CLOSED'">휴무</small>
          </button>
        </div>
        <p v-if="!shown.length" class="sub">오늘 예약할 수 있는 시간이 끝났습니다. 다른 날짜를 선택해 주세요.</p>
      </section>

      <form ref="form" class="card stack side" @submit.prevent="submit">
        <h2>예약 내용</h2>
        <p v-if="from === null" class="sub">시간을 선택해 주세요.</p>
        <template v-else>
          <dl class="kv">
            <dt>날짜</dt><dd>{{ ymd(date) }}</dd>
            <dt>시간</dt><dd class="num">{{ hh(from) }}~{{ mode === 'DAY' ? '24:00' : hh(to! + 1) }}{{ mode === 'DAY' ? ' (1일권)' : ` (${hours}시간)` }}</dd>
            <template v-if="price?.discount"><dt>정가</dt><dd class="num">{{ won(price.list) }}</dd><dt>할인</dt><dd class="num">-{{ won(price.discount) }}</dd></template>
            <dt>입금할 금액</dt><dd class="total num">{{ won(price?.amount) }}</dd>
          </dl>
          <p v-if="dayCheaper" class="warn">1일권({{ won(d.room.day!.amount) }})이 더 저렴합니다. <button type="button" class="btn sm" @click="setMode('DAY')">1일권으로 바꾸기</button></p>
          <p v-if="noRefund" class="warn">이용 시작까지 {{ d.refund_limit_hours }}시간이 남지 않아, 입금이 확인된 뒤에는 취소해도 환불되지 않습니다.</p>
          <label v-if="auth.user" class="f">입금자명<small>통장에 찍히는 이름과 같아야 확인이 빠릅니다.</small><input v-model="depositor" maxlength="30" required /></label>
        </template>
        <button class="btn main wide" :disabled="from === null || busy">{{ auth.user ? '예약 신청' : '로그인하고 예약' }}</button>
        <p class="sub small">신청 후 계좌이체로 입금하면 확정됩니다.</p>
      </form>
    </div>
    <div v-if="from !== null && !seen" class="bar">
      <span><b class="num">{{ won(price?.amount) }}</b><small class="num">{{ hh(from) }}~{{ mode === 'DAY' ? '24:00' : hh(to! + 1) }}</small></span>
      <button type="button" class="btn main" @click="toForm">예약 내용 확인</button>
    </div>
  </div>
</template>

<style scoped>
.head { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 24px; align-items: center; }
.head.one { grid-template-columns: minmax(0, 1fr); }
.ph { aspect-ratio: 16 / 8; overflow: hidden; border-radius: var(--r-l); }
.main2 { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 16px; align-items: start; }
.side { position: sticky; top: 76px; }
.total { font-size: 20px; font-weight: 700; }
.hours { display: grid; grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); gap: 8px; }
.hours button { min-height: 52px; border: 1px solid var(--field); border-radius: var(--r); background: #fff; font-weight: 600; font-variant-numeric: tabular-nums; cursor: pointer; }
.hours button small { display: block; font-weight: 400; font-size: 12px; line-height: 1.2; }
.hours button:hover:enabled { border-color: var(--main); background: var(--soft); }
.hours button.on, .hours button.on:hover { background: var(--main); border-color: var(--main); color: #fff; opacity: 1; }
.hours button:disabled:not(.on) { background: var(--off); border-color: transparent; color: var(--off-ink); cursor: default; }
.bar { display: none; }
@media (max-width: 820px) {
  .bar { position: fixed; z-index: 10; inset: auto 0 0; display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 12px 16px calc(12px + env(safe-area-inset-bottom)); border-top: 1px solid var(--line); background: #fff; }
  .bar b { display: block; font-size: 18px; line-height: 1.3; } .bar small { color: var(--sub); font-size: 13px; }
  .head, .main2 { grid-template-columns: minmax(0, 1fr); } .side { position: static; }
}
</style>
