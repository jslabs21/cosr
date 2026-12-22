<script setup lang="ts">
import { ref } from 'vue'
import PopupLayer, { type Popup } from '../components/PopupLayer.vue'
import Price, { type PriceInfo } from '../components/Price.vue'
import { api } from '../lib/api'
import { attempt } from '../lib/ui'

const home = ref<{ popups: Popup[]; promo: { name: string; discount_rate: number; end_date: string | null } | null }>()
const rooms = ref<{ hour: PriceInfo; day: PriceInfo | null }[]>([])
const seats = ref<{ price: PriceInfo }[]>([])
const cheapest = (l: (PriceInfo | null)[]) => l.filter((x): x is PriceInfo => !!x).sort((a, b) => a.amount - b.amount)[0]

void attempt(async () => {
  const [h, r, s] = await Promise.all([api.get('/home'), api.get('/rooms'), api.get('/seats')])
  home.value = h
  rooms.value = r.list
  seats.value = s.list
})
</script>

<template>
  <div>
    <section class="hero">
      <img src="/img/lounge.webp" alt="긴 테이블과 화분, 개별 책상이 있는 공유오피스 라운지" />
      <div class="txt">
        <h1>회의실은 1시간부터,<br />내 자리는 한 달부터</h1>
        <p>빈 시간을 확인하고 바로 예약하세요.</p>
        <div class="row">
          <RouterLink class="btn main" to="/rooms">회의실 예약</RouterLink>
          <RouterLink class="btn" to="/seats">월 이용권 보기</RouterLink>
        </div>
      </div>
    </section>
    <div class="page">
      <p v-if="home?.promo" class="promo"><b>{{ home.promo.name }}</b> 지금 신청하면 모든 상품 {{ home.promo.discount_rate }}% 할인<span v-if="home.promo.end_date"> ({{ home.promo.end_date }}까지)</span></p>
      <div class="two">
        <RouterLink to="/rooms" class="card item">
          <h2>회의실</h2>
          <p class="sub">정시부터 1시간 단위로 예약합니다. 오래 쓴다면 자정까지 쓰는 1일권이 더 저렴합니다.</p>
          <dl class="kv">
            <template v-if="cheapest(rooms.map((r) => r.hour))"><dt>시간제</dt><dd><Price :p="cheapest(rooms.map((r) => r.hour))!" unit="1시간" /></dd></template>
            <template v-if="cheapest(rooms.map((r) => r.day))"><dt>1일권</dt><dd><Price :p="cheapest(rooms.map((r) => r.day))!" unit="자정까지" /></dd></template>
          </dl>
        </RouterLink>
        <RouterLink to="/seats" class="card item">
          <h2>월 이용권</h2>
          <p class="sub">지정 좌석이나 2인 개인실을 기간 동안 혼자 사용합니다. 자리는 직접 고릅니다.</p>
          <dl class="kv">
            <template v-if="cheapest(seats.map((r) => r.price))"><dt>1개월</dt><dd><Price :p="cheapest(seats.map((r) => r.price))!" unit="부터" /></dd></template>
          </dl>
        </RouterLink>
      </div>
    </div>
    <PopupLayer v-if="home" :popups="home.popups" />
  </div>
</template>

<style scoped>
.hero { position: relative; background: var(--ink); }
.hero img { width: 100%; height: clamp(300px, 46vw, 520px); object-fit: cover; }
.txt { position: absolute; left: max(20px, calc(50% - 520px)); bottom: 36px; display: grid; gap: 12px; padding: 24px 28px; border-radius: 14px; background: rgb(255 255 255 / .94); }
.txt h1 { font-size: clamp(24px, 3.4vw, 36px); }
.promo { padding: 14px 18px; border-radius: var(--r); background: var(--main); color: #fff; }
.two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 16px; }
.item { display: grid; gap: 12px; align-content: start; text-decoration: none; }
.item:hover { border-color: var(--main); }
@media (max-width: 640px) { .hero img { height: 230px; } .txt { position: static; border-radius: 0; background: #fff; padding: 22px 20px; } }
</style>
