<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DateNav from '../components/DateNav.vue'
import PromoLine from '../components/PromoLine.vue'
import RoomFind from '../components/RoomFind.vue'
import RoomRows, { type Room } from '../components/RoomRows.vue'
import SeatPick, { type Seat } from '../components/SeatPick.vue'
import SitePage from '../components/SitePage.vue'
import Wait from '../components/Wait.vue'
import { api } from '../lib/api'
import { pickDay, ymd } from '../lib/format'
import { useLoad } from '../lib/list'
/** 회의실은 예약 화면으로 이동하고, 오픈룸과 프라이빗룸은 이 화면에서 자리를 고른다 */
const KINDS = [['room', '회의실'], ['open', '오픈룸'], ['private', '프라이빗룸']] as const
type Kind = (typeof KINDS)[number][0]
const route = useRoute(), router = useRouter()
const n = Number(route.query.people)
const date = ref(pickDay(route.query.date)), people = ref<number | ''>(Number.isInteger(n) && n >= 1 && n <= 20 ? n : '')
const kind = ref<Kind>(KINDS.find(([k]) => k === route.query.type)?.[0] ?? 'room')
interface Data { date: string; promo: any; rooms?: Room[]; seats?: Seat[]; units?: string[]; dayStart?: number | null; limit?: number }
const d = ref<Data>()
const { loading, error, load } = useLoad(async (): Promise<Data> => {
  if (kind.value === 'room') { const r = await api.get('/rooms', { date: date.value }); return { date: r.date, promo: r.promo, rooms: r.list } }
  const [r, h] = await Promise.all([api.get('/seats', { start: date.value, unit: 'DAY' }), api.get('/home')])
  return { date: r.start, promo: r.promo, seats: r.list, units: r.units, dayStart: r.day_start, limit: h.refund_limit_hours }
}, (r) => { d.value = r })
watch(date, load)
watch(kind, () => { d.value = undefined; void load() })
watch([date, people, kind], () => router.replace({ query: { date: date.value, ...(kind.value === 'room' ? {} : { type: kind.value }), ...(people.value === '' ? {} : { people: people.value }) } }))
// 1일 요금이 없는 회의실은 하루 단위로 팔지 않는다
const rooms = computed(() => (d.value?.rooms ?? []).filter((r) => r.day && (people.value === '' || r.capacity >= people.value)))
const seats = computed(() => (d.value?.seats ?? []).filter((s) => (kind.value === 'private') === s.capacity > 1))
const from = computed(() => `${String(d.value?.dayStart ?? 0).padStart(2, '0')}:00`)
const noRefund = computed(() => !!d.value?.limit && new Date(`${d.value.date}T${from.value}:00+09:00`).getTime() - Date.now() < d.value.limit * 3600_000)
</script>
<template>
  <SitePage title="일별 예약" lead="날짜를 고르면 그날 자정까지 쓸 수 있습니다.">
    <div class="tabs"><button v-for="[k, name] in KINDS" :key="k" :class="{ on: kind === k }" :aria-pressed="kind === k" @click="kind = k">{{ name }}</button></div>
    <div class="card find">
      <div class="f">이용일<DateNav v-model="date" /></div>
      <RoomFind v-if="kind === 'room'" v-model="people" />
    </div>
    <PromoLine :promo="d?.promo" />
    <Wait v-if="error || !d" :error="error" :rows="[88, 88, 88]" @retry="load" />
    <!-- 날짜를 바꾸고 새로 조회하는 동안에는 이전 날짜의 예약 버튼을 누를 수 없다 -->
    <RoomRows v-else-if="d.rooms && rooms.length" photo :inert="loading" :rooms="rooms" :date="d.date" />
    <p v-else-if="d.rooms" class="card sub none">NO DATA</p>
    <div v-else-if="!seats.length" class="card stack none"><p>하루 요금을 준비하고 있습니다. 지금은 월별로 예약할 수 있습니다.</p><RouterLink class="btn" to="/seats">월별 예약 보기</RouterLink></div>
    <p v-else-if="d.dayStart === null" class="warn">이 날짜는 예약이 마감되었습니다. 다른 날짜를 선택해 주세요.</p>
    <SeatPick v-else :list="seats" :start="d.date" :start-hour="d.dayStart" unit="1일" :when="`${ymd(d.date)} ${from}~24:00`" :loading="loading" @reload="load">
      <template #note>
        <p v-if="noRefund" class="warn">이용 시작까지 {{ d.limit }}시간이 남지 않아, 입금이 확인된 뒤에는 취소해도 환불되지 않습니다.</p>
        <p v-else class="sub small">이용 시작 {{ d.limit }}시간 전까지 취소하면 전액 환불하고, 그 뒤에는 환불하지 않습니다.</p>
      </template>
    </SeatPick>
  </SitePage>
</template>
<style scoped>
.find { display: flex; flex-wrap: wrap; gap: 16px 20px; align-items: end; } .find > :deep(label) { flex: 0 1 160px; }
.f { display: grid; gap: 8px; font-weight: 600; font-size: 14px; }
.none { padding: 44px 16px; justify-items: center; text-align: center; }
@media (max-width: 760px) { .find > :deep(label) { flex: 1 1 100%; } }
</style>
