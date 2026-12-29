<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import PopupLayer, { type Popup } from '../components/PopupLayer.vue'
import Price, { type PriceInfo } from '../components/Price.vue'
import PromoLine from '../components/PromoLine.vue'
import RoomFind from '../components/RoomFind.vue'
import RoomRows, { type Room } from '../components/RoomRows.vue'
import Wait from '../components/Wait.vue'
import { api } from '../lib/api'
import { addDays, MAX_AHEAD, todayKst, ymd } from '../lib/format'
import { useLoad } from '../lib/list'

interface Seat { grade_id: number; grade_name: string; capacity: number; price: PriceInfo; taken: number }
const router = useRouter(), today = todayKst()
const home = ref<{ popups: Popup[]; promo: { name: string; end_date: string | null } | null }>()
const rooms = ref<{ date: string; list: Room[] }>(), seats = ref<Seat[]>([])
const { error, load } = useLoad(async () => {
  const [h, r, s] = await Promise.all([api.get('/home'), api.get('/rooms', { date: today }), api.get('/seats')])
  // 오후에는 오늘 1일권이 끝나므로 내일을 보여준다
  const open = r.list.some((x: Room) => x.day_start !== null) ? r : await api.get('/rooms', { date: addDays(today, 1) })
  return { h, r: open, s }
}, ({ h, r, s }) => { home.value = h; rooms.value = { ...r, list: r.list.filter((x: Room) => x.day) }; seats.value = s.list; if (date.value === today) date.value = r.date })

const date = ref(today), people = ref<number | ''>('')
const go = () => router.push({ path: '/rooms', query: { date: date.value, ...(people.value === '' ? {} : { people: people.value }) } })

/** 등급별 가장 싼 요금과 남은 자리 */
const grades = computed(() => {
  const m = new Map<number, { id: number; name: string; capacity: number; price: PriceInfo; left: number }>()
  for (const s of seats.value) {
    const g = m.get(s.grade_id) ?? { id: s.grade_id, name: s.grade_name, capacity: s.capacity, price: s.price, left: 0 }
    if (!s.taken) g.left++
    m.set(s.grade_id, g)
  }
  return [...m.values()]
})
</script>

<template>
  <div>
    <section class="hero">
      <img src="/img/main-hall.webp" alt="가운데 긴 나무 테이블과 벽 쪽 칸막이 책상, 큰 창과 복합기가 있는 밝은 공간" />
      <form class="find" @submit.prevent="go">
        <h1>하루 또는 한 달, 필요한 만큼 예약하세요</h1>
        <div class="fields">
          <label class="f d">이용일<input v-model="date" type="date" :min="today" :max="addDays(today, MAX_AHEAD)" required /></label>
          <RoomFind v-model="people" />
          <button class="btn main">빈 회의실 보기</button>
        </div>
      </form>
    </section>
    <div class="page">
      <PromoLine :promo="home?.promo" />
      <Wait v-if="error || !rooms" :error="error" :rows="[28, 240, 28, 160]" @retry="load" />
      <template v-else>
        <section v-if="rooms.list.length">
          <div class="row between"><h2>{{ rooms.date === today ? '오늘' : '내일' }} 비어 있는 회의실</h2><span class="sub num">{{ ymd(rooms.date) }}</span></div>
          <RoomRows :rooms="rooms.list" :date="rooms.date" />
        </section>
        <section v-if="grades.length">
          <div class="row between"><h2>월 이용권</h2><RouterLink class="more-link" to="/seats">자리 고르기</RouterLink></div>
          <ul class="grades">
            <li v-for="g in grades" :key="g.id"><RouterLink to="/seats">
              <span><b>{{ g.name }}</b><small class="sub">{{ g.capacity }}인</small></span>
              <span :class="g.left ? 'left' : 'sub'">{{ g.left ? `오늘부터 가능한 자리 ${g.left}개` : '오늘은 빈자리 없음' }}</span>
              <Price :p="g.price" unit="1개월" />
            </RouterLink></li>
          </ul>
        </section>
      </template>
    </div>
    <PopupLayer v-if="home" :popups="home.popups" />
  </div>
</template>

<style scoped>
.hero { --over: 56px; position: relative; margin-bottom: var(--over); }
.hero img { width: 100%; height: clamp(300px, 34vw, 460px); object-fit: cover; object-position: 50% 78%; background: var(--wait); }
.find { position: absolute; left: 50%; bottom: calc(var(--over) * -1); transform: translateX(-50%); width: min(1040px, 100% - 40px); display: grid; gap: 20px; padding: 24px; border: 1px solid var(--line); border-radius: var(--r-l); background: #fff; }
.find h1 { font-size: clamp(24px, 3vw, 32px); }
.fields { display: grid; grid-template-columns: 1fr 1fr auto; gap: 12px; align-items: end; } .fields .btn { padding-inline: 24px; }
section > .row { margin-bottom: 12px; }
.page { gap: 24px; }
.grades { margin: 0; padding: 0; list-style: none; background: #fff; border: 1px solid var(--line); border-radius: var(--r-l); overflow: hidden; }
.grades li + li { border-top: 1px solid var(--line-2); }
.grades a { display: grid; grid-template-columns: minmax(180px, 1fr) minmax(0, 2.2fr) auto; gap: 8px 24px; align-items: center; padding: 16px 20px; text-decoration: none; } .grades a:hover { background: var(--hover); }
.grades b { margin-right: 8px; font-size: 16px; } .grades a > :nth-child(2), small { font-size: 14px; } .left { color: var(--main); font-weight: 600; }
@media (max-width: 760px) {
  .hero { margin: 0; background: #fff; border-bottom: 1px solid var(--line); } .hero img { height: 220px; object-position: 50% 85%; }
  .find { position: static; transform: none; width: 100%; padding: 20px 16px; gap: 16px; border: 0; border-radius: 0; }
  .fields { grid-template-columns: repeat(2, minmax(0, 1fr)); } .d, .fields .btn { grid-column: 1 / -1; }
  .grades a { grid-template-columns: minmax(0, 1fr) auto; padding: 16px; } .grades a > :nth-child(2) { order: 3; grid-column: 1 / -1; }
}
</style>
