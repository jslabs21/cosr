<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DateNav from '../components/DateNav.vue'
import Photo from '../components/Photo.vue'
import Price from '../components/Price.vue'
import { api } from '../lib/api'
import { todayKst } from '../lib/format'
import { latestOnly } from '../lib/ui'
const route = useRoute(), router = useRouter()
const date = ref(String(route.query.date ?? todayKst()))
const list = ref<any[]>(), promo = ref<any>()
const latest = latestOnly()
const load = () => latest(() => api.get('/rooms', { date: date.value }), (r) => { list.value = r.list; promo.value = r.promo })
watch(date, () => { void router.replace({ query: { date: date.value } }); void load() })
void load()
</script>
<template>
  <div class="page">
    <div class="row between"><h1>회의실</h1><DateNav v-model="date" /></div>
    <p v-if="promo" class="badge green tag">{{ promo.name }} 적용가</p>
    <p v-if="list && !list.length" class="card sub">NO DATA</p>
    <div class="grid">
      <RouterLink v-for="r in list" :key="r.space_id" :to="{ path: `/rooms/${r.space_id}`, query: { date } }" class="card room">
        <div class="ph"><Photo :path="r.image_path" :alt="r.name" /></div>
        <div class="in">
          <h2>{{ r.name }}</h2>
          <p class="sub">최대 {{ r.capacity }}명<template v-if="r.description">, {{ r.description }}</template></p>
          <p><Price :p="r.hour" unit="1시간" /></p>
          <p v-if="r.day"><Price :p="r.day" unit="1일권" /></p>
          <p :class="r.free_hours ? 'free' : 'sub'">{{ r.free_hours ? `예약 가능 ${r.free_hours}시간` : '예약 마감' }}</p>
        </div>
      </RouterLink>
    </div>
  </div>
</template>
<style scoped>
.tag { justify-self: start; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 16px; }
.room { padding: 0; overflow: hidden; text-decoration: none; } .room:hover { border-color: var(--main); }
.ph { aspect-ratio: 16 / 9; } .in { display: grid; gap: 6px; padding: 16px 18px 18px; }
.free { color: var(--main); font-weight: 600; }
</style>
