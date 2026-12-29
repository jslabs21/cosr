<script setup lang="ts">
import { computed } from 'vue'
import Photo from './Photo.vue'
import Price, { type PriceInfo } from './Price.vue'
/** 회의실 한 줄에 1일 요금과 예약 버튼. day_start는 그날 이용을 시작할 수 있는 가장 빠른 시각이고, 예약할 수 없으면 null */
export interface Room { space_id: number; name: string; capacity: number; description: string | null; image_path: string | null; day: PriceInfo | null; day_start: number | null }
const p = defineProps<{ rooms: Room[]; date: string; photo?: boolean }>()
const photos = computed(() => p.photo && p.rooms.some((r) => r.image_path)) // 등록된 사진이 하나도 없으면 사진 칸을 두지 않는다
const to = (r: Room) => ({ path: `/rooms/${r.space_id}`, query: { date: p.date } })
</script>
<template>
  <ul class="rooms" :class="{ photos }">
    <li v-for="r in rooms" :key="r.space_id">
      <RouterLink v-if="photos" class="ph" :to="to(r)" tabindex="-1" aria-hidden="true"><Photo :path="r.image_path" alt="" /></RouterLink>
      <div class="nm">
        <RouterLink :to="to(r)">{{ r.name }}</RouterLink>
        <p class="sub">최대 {{ r.capacity }}명<template v-if="r.description">, {{ r.description }}</template></p>
      </div>
      <Price v-if="r.day" class="pr" :p="r.day" unit="1일" />
      <RouterLink v-if="r.day_start !== null" class="btn main go" :to="to(r)" :aria-label="`${r.name} 예약하기`">예약하기</RouterLink>
      <span v-else class="sub go">예약 마감</span>
    </li>
  </ul>
</template>
<style scoped>
.rooms { margin: 0; padding: 0; list-style: none; background: #fff; border: 1px solid var(--line); border-radius: var(--r-l); }
li { display: grid; grid-template: 'nm pr go' auto / minmax(0, 1fr) auto 104px; gap: 8px 20px; align-items: center; padding: 16px 20px; }
.photos li { grid-template: 'ph nm pr go' auto / 180px minmax(0, 1fr) auto 104px; }
li + li { border-top: 1px solid var(--line-2); }
.ph { grid-area: ph; aspect-ratio: 3 / 2; overflow: hidden; border-radius: var(--r); }
.nm { grid-area: nm; } .nm a { font-size: 16px; font-weight: 700; text-decoration: none; } .nm a:hover { text-decoration: underline; text-underline-offset: 4px; } .nm p { font-size: 14px; }
.pr { grid-area: pr; } .go { grid-area: go; text-align: center; }
@media (max-width: 760px) {
  li, .photos li { grid-template: 'nm nm' auto 'pr go' auto / minmax(0, 1fr) auto; gap: 12px; padding: 16px; }
  .photos li { grid-template: 'ph ph' auto 'nm nm' auto 'pr go' auto / minmax(0, 1fr) auto; } .ph { aspect-ratio: 16 / 9; }
}
</style>
