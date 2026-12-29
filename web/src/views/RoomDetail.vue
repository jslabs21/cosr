<script setup lang="ts">
import { computed, ref, watch } from 'vue'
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

// 날짜만 고르는 1일 예약. 시작 시각은 서버가 정한 가장 빠른 시각(day_start)이고 그날 자정에 끝난다
const route = useRoute(), router = useRouter(), auth = useAuth()
const date = ref(pickDay(route.query.date))
const d = ref<{ date: string; room: { space_id: number; name: string; capacity: number; description: string | null; image_path: string | null; day: PriceInfo | null; day_start: number | null }; refund_limit_hours: number; promo: { name: string; end_date: string | null } | null }>()
const depositor = ref(auth.user?.name ?? ''), busy = ref(false)
if (route.query.date !== undefined && route.query.date !== date.value) toast('선택한 날짜는 예약할 수 없어 오늘 날짜로 바꿨습니다.', true)

const { loading, error, load } = useLoad(() => api.get(`/rooms/${route.params.id}`, { date: date.value }), (r) => { d.value = r })
// 로그인하고 돌아와도 고른 날짜가 남도록 주소에 적는다
watch(date, () => { void router.replace({ query: { date: date.value } }); void load() })

const start = computed(() => d.value?.room.day_start ?? null)
const can = computed(() => start.value !== null && !!d.value?.room.day)
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`
const noRefund = computed(() => can.value && new Date(`${d.value!.date}T${hh(start.value!)}:00+09:00`).getTime() - Date.now() < d.value!.refund_limit_hours * 3600_000)

async function submit() {
  if (!auth.user) return router.push({ path: '/login', query: { next: route.fullPath } })
  if (auth.isStaff) return toast('직원 계정으로는 신청할 수 없습니다. 관리 화면의 대리 예약을 써 주세요.', true)
  busy.value = true
  let id = 0
  const ok = await attempt(async () => {
    id = (await api.post<{ order_id: number }>('/my/bookings', {
      space_id: d.value!.room.space_id, date: d.value!.date, start_hour: start.value, price_type: 'DAY', depositor_name: depositor.value,
    })).order_id
  })
  busy.value = false
  if (ok) await router.push(`/orders/${id}`)
  else await load()
}
</script>

<template>
  <div v-if="error || !d" class="page"><Wait :error="error" :rows="[140, 360]" @retry="load" /></div>
  <div v-else class="page">
    <RouterLink class="more-link" :to="{ path: '/rooms', query: { date } }">다른 회의실 보기</RouterLink>
    <div class="main2">
      <div class="stack">
        <div v-if="d.room.image_path" class="ph"><Photo :path="d.room.image_path" :alt="d.room.name" /></div>
        <h1>{{ d.room.name }}</h1>
        <p class="sub">최대 {{ d.room.capacity }}명<template v-if="d.room.description">, {{ d.room.description }}</template></p>
        <dl v-if="d.room.day" class="kv"><dt>1일 요금</dt><dd><Price :p="d.room.day" /></dd></dl>
        <PromoLine :promo="d.promo" />
      </div>

      <form class="card stack" @submit.prevent="submit">
        <h2>예약 내용</h2>
        <div class="f">이용일<DateNav v-model="date" /></div>
        <div class="stack" :inert="loading">
          <template v-if="can">
            <dl class="kv">
              <dt>이용 시간</dt><dd class="num">{{ ymd(d.date) }} {{ hh(start!) }}~24:00</dd>
              <template v-if="d.room.day!.discount"><dt>정가</dt><dd class="num">{{ won(d.room.day!.list) }}</dd><dt>할인</dt><dd class="num">-{{ won(d.room.day!.discount) }}</dd></template>
              <dt>입금할 금액</dt><dd class="total num">{{ won(d.room.day!.amount) }}</dd>
            </dl>
            <p v-if="noRefund" class="warn">이용 시작까지 {{ d.refund_limit_hours }}시간이 남지 않아, 입금이 확인된 뒤에는 취소해도 환불되지 않습니다.</p>
            <label v-if="auth.user" class="f">입금자명<small>통장에 찍히는 이름과 같아야 확인이 빠릅니다.</small><input v-model="depositor" maxlength="30" required /></label>
          </template>
          <p v-else class="warn">이 날짜는 예약이 마감되었습니다. 다른 날짜를 선택해 주세요.</p>
          <button class="btn main wide" :disabled="!can || busy || loading">{{ auth.user ? '예약 신청' : '로그인하고 예약' }}</button>
        </div>
        <p class="sub small">신청 후 계좌이체로 입금하면 확정됩니다.</p>
      </form>
    </div>
  </div>
</template>

<style scoped>
.page { gap: 12px; } .more-link { justify-self: start; }
.main2 { display: grid; grid-template-columns: minmax(0, 1fr) 380px; gap: 32px; align-items: start; }
.ph { aspect-ratio: 16 / 9; overflow: hidden; border-radius: var(--r-l); }
div.f { display: grid; gap: 8px; font-weight: 600; font-size: 14px; }
.total { font-size: 20px; font-weight: 700; }
@media (max-width: 820px) { .main2 { grid-template-columns: minmax(0, 1fr); gap: 20px; } }
</style>
