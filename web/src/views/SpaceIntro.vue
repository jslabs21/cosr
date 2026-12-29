<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import Photo from '../components/Photo.vue'
import Price, { type PriceInfo } from '../components/Price.vue'
import SitePage from '../components/SitePage.vue'
import Wait from '../components/Wait.vue'
import { api } from '../lib/api'
import { useLoad } from '../lib/list'
import { term } from '../lib/site'
/** 오픈룸은 1인 좌석, 프라이빗룸은 2인 이상 개인실 등급이다 */
const TEXT = {
  open: { title: '오픈룸', lead: '라운지에서 내 자리를 정해 하루 또는 월 단위로 쓰는 공간입니다.', img: '/img/lounge.webp', alt: '긴 공용 테이블과 화분, 벽 쪽 개별 책상이 있는 라운지',
    points: ['자리를 직접 고르고, 이용 기간 동안 그 자리를 혼자 씁니다.', '벽을 보고 앉는 개별 책상과 여럿이 앉는 긴 테이블이 한 공간에 있습니다.', '같은 라운지에 정수기와 사물함이 있습니다.'] },
  private: { title: '프라이빗룸', lead: '문을 닫고 일할 수 있는 개인 사무실입니다.', img: '/img/office.webp', alt: '유리문 안에 책상과 의자 두 개가 놓인 개인 사무실',
    points: ['유리문으로 나뉜 방 하나를 통째로 씁니다.', '의자 두 개가 나란히 있어 두 사람이 함께 일할 수 있습니다.', '라운지와 같은 층에 있습니다.'] },
}
interface Seat { grade_id: number; grade_name: string; capacity: number; image_path: string | null; price: PriceInfo; taken: number }
const kind = useRoute().path === '/spaces/private' ? 'private' : 'open', t = TEXT[kind]
const d = ref<{ months: number; list: Seat[] }>()
const { error, load } = useLoad(() => api.get('/seats'), (r) => { d.value = r })
const seats = computed(() => (d.value?.list ?? []).filter((s) => (kind === 'private') === s.capacity > 1))
const grades = computed(() => [...new Map(seats.value.map((s) => [s.grade_id, s])).values()].map((s) => ({ ...s, left: seats.value.filter((x) => x.grade_id === s.grade_id && !x.taken).length })))
</script>
<template>
  <SitePage :title="t.title" :lead="t.lead">
    <div class="ph"><Photo :path="seats.find((s) => s.image_path)?.image_path" :fallback="t.img" :alt="t.alt" /></div>
    <ul class="pt"><li v-for="p in t.points" :key="p">{{ p }}</li></ul>
    <section class="stack">
      <h2>요금과 남은 자리</h2>
      <Wait v-if="error || !d" :error="error" :rows="[72]" @retry="load" />
      <p v-else-if="!grades.length" class="card sub">NO DATA</p>
      <ul v-else class="gr">
        <li v-for="g in grades" :key="g.grade_id"><b>{{ g.grade_name }}</b><span :class="g.left ? 'left' : 'sub'">{{ g.left ? `오늘부터 가능한 자리 ${g.left}개` : '오늘은 빈자리 없음' }}</span><Price :p="g.price" :unit="term(d.months)" /></li>
      </ul>
      <div class="row"><RouterLink class="btn main" to="/seats">자리 고르기</RouterLink><RouterLink class="btn" to="/price">전체 요금 보기</RouterLink></div>
    </section>
  </SitePage>
</template>
<style scoped>
.ph { aspect-ratio: 16 / 9; overflow: hidden; border-radius: var(--r-l); }
.pt { display: grid; gap: 8px; margin: 0; padding-left: 20px; font-size: 16px; } .pt li::marker { color: var(--main); }
.gr { margin: 0; padding: 0; list-style: none; background: #fff; border: 1px solid var(--line); border-radius: var(--r-l); }
.gr li { display: grid; grid-template-columns: minmax(140px, 1fr) minmax(0, 1.4fr) auto; gap: 8px 20px; align-items: center; padding: 16px 20px; } .gr li + li { border-top: 1px solid var(--line-2); }
.left { color: var(--main); font-weight: 600; }
@media (max-width: 760px) { .gr li { grid-template-columns: minmax(0, 1fr) auto; padding: 16px; } .gr li > :nth-child(2) { order: 3; grid-column: 1 / -1; font-size: 14px; } }
</style>
