<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AdminOrder from '../../components/AdminOrder.vue'
import DataGrid from '../../components/DataGrid.vue'
import Icon from '../../components/Icon.vue'
import State from '../../components/State.vue'
import Wait from '../../components/Wait.vue'
import { api } from '../../lib/api'
import { addDays, tel, todayKst, WEEK, weekday, ymd } from '../../lib/format'
import { useLoad } from '../../lib/list'
// 월 달력 + 선택한 날의 회의실별 시간표와 하루 이용권
const today = todayKst()
const month = ref(today.slice(0, 7)), day = ref(today), pick = ref(0)
const data = ref<{ bookings: any[]; day_passes: any[]; closures: any[] }>({ bookings: [], day_passes: [], closures: [] })
const rooms = ref<any[]>([])
const days = computed(() => { const first = `${month.value}-01`, s = addDays(first, -weekday(first)); return Array.from({ length: 42 }, (_, i) => addDays(s, i)) })
const { error, load } = useLoad(async () => {
  const [cal, sp] = await Promise.all([api.get('/admin/calendar', { from: days.value[0], to: days.value[41] }), api.get('/admin/spaces')])
  return { cal, sp }
}, ({ cal, sp }) => { data.value = cal; rooms.value = sp.list.filter((s: any) => s.space_type === 'ROOM' && s.use_yn === 'Y') })
watch(month, load)
function move(n: number) {
  const [y, m] = month.value.split('-').map(Number), d = new Date(y, m - 1 + n, 1)
  month.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  // 고른 날이 불러온 달 밖이면 아래 시간표가 예약이 없는 것처럼 비어 보인다
  day.value = today.startsWith(month.value) ? today : `${month.value}-01`
}
const byDay = (d: string) => data.value.bookings.filter((b) => b.start_at.startsWith(d))
const seats = (d: string) => data.value.day_passes.filter((p) => p.start_at === d)
/** 그날의 회의실 예약과 하루 이용권 수 */
const count = (d: string) => byDay(d).length + seats(d).length
const closedOn = (d: string) => data.value.closures.some((c) => c.start_at < `${addDays(d, 1)} 00:00:00` && c.end_at > `${d} 00:00:00`)
/** 그날의 시각을 0~100% 위치로 */
const pos = (at: string) => (at.slice(0, 10) < day.value ? 0 : at.slice(0, 10) > day.value ? 100 : ((+at.slice(11, 13) + +at.slice(14, 16) / 60) / 24) * 100)
const bar = (a: string, b: string) => ({ left: `${pos(a)}%`, width: `${pos(b) - pos(a)}%` })
const hm = (b: any) => `${b.start_at.slice(11, 16)}~${b.end_at.slice(11, 16) === '00:00' ? '24:00' : b.end_at.slice(11, 16)}`
</script>
<template>
  <div class="page">
    <div class="row between"><h1>예약 달력</h1>
      <div class="row"><button class="btn sm ic" aria-label="지난달" @click="move(-1)"><Icon name="left" /></button><b class="num">{{ month.replace('-', '년 ') }}월</b><button class="btn sm ic" aria-label="다음 달" @click="move(1)"><Icon name="right" /></button>
        <button class="btn sm" @click="month = today.slice(0, 7); day = today">오늘</button></div></div>
    <Wait v-if="error" :error="error" :rows="[]" @retry="load" />
    <template v-else>
    <div class="cal">
      <b v-for="w in WEEK" :key="w">{{ w }}</b>
      <button v-for="d in days" :key="d" :class="{ out: !d.startsWith(month), on: d === day, today: d === today }" :aria-label="`${d} 예약 ${count(d)}건`" @click="day = d">
        <span class="num">{{ +d.slice(8) }}</span>
        <i v-if="closedOn(d)" class="closed">휴무</i>
        <em v-if="count(d)">예약 {{ count(d) }}</em>
      </button>
    </div>
    <h2>{{ ymd(day) }} 회의실</h2>
    <div class="scroll"><div class="tl">
      <div class="tr head"><span /><div><small v-for="h in 12" :key="h" class="num" :style="{ left: `${((h - 1) / 12) * 100}%` }">{{ (h - 1) * 2 }}시</small></div></div>
      <div v-for="r in rooms" :key="r.space_id" class="tr"><span>{{ r.name }}</span>
        <div>
          <i v-for="c in data.closures.filter((c) => c.space_id === r.space_id && pos(c.end_at) > pos(c.start_at))" :key="c.closure_id" class="off" :style="bar(c.start_at, c.end_at)" :title="c.reason ?? '휴무'">휴무</i>
          <button v-for="b in byDay(day).filter((b) => b.space_id === r.space_id)" :key="b.order_id" :class="{ hold: b.res_status === 'HOLD', one: pos(b.end_at) - pos(b.start_at) < 5 }" :style="bar(b.start_at, b.end_at)" :title="`${hm(b)} ${b.user_name}`" @click="pick = b.order_id">{{ b.user_name }}</button>
        </div></div>
      <p v-if="!rooms.length" class="sub none">NO DATA</p>
    </div></div>
    <p class="sub small">진한 색은 확정, 점선은 입금 확인 전입니다.</p>
    <h2>{{ ymd(day) }} 좌석·개인실 하루 이용권</h2>
    <DataGrid clickable :rows="seats(day)" :cols="[{ key: 'space_name', name: '자리' }, { key: 'user_name', name: '고객' }, { key: 'user_phone', name: '연락처' }, { key: 'status', name: '상태' }]" @pick="(r: any) => (pick = r.order_id)">
      <template #user_phone="{ row }"><span class="num">{{ tel(row.user_phone) }}</span></template>
      <template #status="{ row }"><State :o="row as any" /></template>
    </DataGrid>
    </template>
    <AdminOrder v-if="pick" :id="pick" @close="pick = 0" @changed="load" />
  </div>
</template>
<style scoped>
.cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); background: #fff; border: 1px solid var(--line); border-radius: var(--r-l); overflow: hidden; }
.cal > b { padding: 8px; text-align: center; font-size: 13px; font-weight: 600; color: var(--sub); background: var(--head); }
.cal button { display: flex; flex-direction: column; gap: 4px; min-height: 76px; padding: 8px; border: 0; border-top: 1px solid var(--line-2); background: none; text-align: left; cursor: pointer; }
.cal button:hover { background: var(--hover); } .cal button:focus-visible { outline-offset: -2px; } .out { opacity: .4; } .cal .on { background: var(--soft); box-shadow: inset 0 0 0 2px var(--main); }
.today span { font-weight: 700; color: var(--main); }
em, .closed { font-style: normal; font-size: 12px; padding: 0 4px; border-radius: var(--r-s); background: var(--main); color: #fff; align-self: flex-start; white-space: nowrap; } .closed { background: var(--line); color: var(--ink); }
.scroll { overflow-x: auto; background: #fff; border: 1px solid var(--line); border-radius: var(--r-l); }
.tl { min-width: 1160px; padding: 12px 16px 12px 0; }
.tr { display: grid; grid-template-columns: 132px 1fr; align-items: center; border-top: 1px solid var(--line-2); } .tr.head { border: 0; }
.tr > span { position: sticky; left: 0; z-index: 1; align-self: stretch; display: flex; align-items: center; padding: 0 8px 0 16px; background: #fff; } /* 옆으로 밀어도 회의실 이름이 남는다 */
.tr > div { position: relative; height: 44px; background: repeating-linear-gradient(90deg, var(--line-2) 0 1px, transparent 1px calc(100% / 24)); } .head > div { height: 24px; background: none; }
.head small { position: absolute; color: var(--sub); }
.tr button, .off { position: absolute; top: 6px; height: 32px; padding: 0 8px; overflow: hidden; border: 0; border-radius: var(--r-s); background: var(--main); color: #fff; font-size: 13px; font-style: normal; white-space: nowrap; text-overflow: ellipsis; text-align: left; }
.tr .one { padding: 0 2px; font-size: 12px; letter-spacing: -.03em; text-align: center; }
.tr button { cursor: pointer; } .tr .hold { background: #fff; color: var(--main-d); border: 1.5px dashed var(--main); } .off { background: var(--line); color: var(--sub); line-height: 32px; }
@media (max-width: 760px) { .cal button { min-height: 56px; padding: 4px; } em { font-size: 11px; } .tr { grid-template-columns: 104px 1fr; } .tr > span { font-size: 13px; } }
.none { padding: 16px; }
</style>
