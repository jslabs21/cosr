<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DateNav from '../components/DateNav.vue'
import PromoLine from '../components/PromoLine.vue'
import RoomFind, { type Find } from '../components/RoomFind.vue'
import RoomRows, { type Room } from '../components/RoomRows.vue'
import Wait from '../components/Wait.vue'
import { api } from '../lib/api'
import { pickDay } from '../lib/format'
import { useLoad } from '../lib/list'
const route = useRoute(), router = useRouter()
const num = (v: unknown, min: number, max: number) => { const n = Number(v); return v && Number.isInteger(n) && n >= min && n <= max ? n : '' }
const date = ref(pickDay(route.query.date)), find = ref<Find>({ from: num(route.query.from, 0, 23), people: num(route.query.people, 1, 20) })
const d = ref<{ date: string; promo: any; list: Room[] }>()
const { loading, error, load } = useLoad(() => api.get('/rooms', { date: date.value }), (r) => { d.value = r })
watch(date, load)
watch([date, find], () => router.replace({ query: { date: date.value, ...(find.value.from === '' ? {} : { from: find.value.from }), ...(find.value.people === '' ? {} : { people: find.value.people }) } }), { deep: true })
const list = computed(() => (d.value?.list ?? []).filter((r) => (find.value.people === '' || r.capacity >= find.value.people) && (find.value.from === '' || r.free.some((h) => h >= +find.value.from))))
</script>
<template>
  <div class="page">
    <h1>회의실</h1>
    <div class="card find">
      <div class="f">이용일<DateNav v-model="date" /></div>
      <RoomFind v-model="find" />
    </div>
    <PromoLine :promo="d?.promo" />
    <Wait v-if="error || !d" :error="error" :rows="[104, 104, 104]" @retry="load" />
    <!-- 날짜를 바꾸고 새로 조회하는 동안에는 이전 날짜의 시간을 누를 수 없다 -->
    <RoomRows v-else-if="list.length" photo :inert="loading" :rooms="list" :date="d.date" :from="+find.from" :max="11" />
    <p v-else class="card sub none">NO DATA</p>
  </div>
</template>
<style scoped>
.find { display: flex; flex-wrap: wrap; gap: 16px 20px; align-items: end; } .find > :deep(label) { flex: 0 1 160px; }
.f { display: grid; gap: 8px; font-weight: 600; font-size: 14px; }
.none { padding: 44px 16px; text-align: center; }
@media (max-width: 760px) { .find { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); } div.f { grid-column: 1 / -1; } }
</style>
