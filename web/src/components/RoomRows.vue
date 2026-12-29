<script setup lang="ts">
import { computed } from 'vue'
import Photo from './Photo.vue'
import Price, { type PriceInfo } from './Price.vue'
/** 회의실 한 줄에 요금과 예약할 수 있는 시작 시간. 시간을 누르면 그 시간이 선택된 예약 화면으로 간다 */
export interface Room { space_id: number; name: string; capacity: number; description: string | null; image_path: string | null; hour: PriceInfo; day: PriceInfo | null; free: number[] }
const p = defineProps<{ rooms: Room[]; date: string; from?: number; max: number; photo?: boolean }>()
const photos = computed(() => p.photo && p.rooms.some((r) => r.image_path)) // 등록된 사진이 하나도 없으면 사진 칸을 두지 않는다
const open = (r: Room) => r.free.filter((h) => h >= (p.from ?? 0))
/** 하나만 남기고 '더'로 접는 것은 뜻이 없으므로 모두 보여준다 */
const cut = (n: number) => (n <= p.max + 1 ? n : p.max)
const to = (r: Room, h?: number) => ({ path: `/rooms/${r.space_id}`, query: { date: p.date, ...(h === undefined ? {} : { h }) } })
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`
</script>
<template>
  <ul class="rooms" :class="{ photos }">
    <li v-for="r in rooms" :key="r.space_id">
      <RouterLink v-if="photos" class="ph" :to="to(r)" tabindex="-1" aria-hidden="true"><Photo :path="r.image_path" alt="" /></RouterLink>
      <div class="nm">
        <RouterLink :to="to(r)">{{ r.name }}</RouterLink>
        <p class="sub">최대 {{ r.capacity }}명<template v-if="r.description">, {{ r.description }}</template></p>
      </div>
      <div class="pr"><Price :p="r.hour" unit="1시간" /><Price v-if="r.day" :p="r.day" unit="1일권" /></div>
      <div class="sl">
        <RouterLink v-for="h in open(r).slice(0, cut(open(r).length))" :key="h" class="slot" :to="to(r, h)" :aria-label="`${r.name} ${hh(h)} 예약`">{{ hh(h) }}</RouterLink>
        <RouterLink v-if="open(r).length > cut(open(r).length)" class="slot etc" :to="to(r)">{{ open(r).length - max }}개 더</RouterLink>
        <p v-if="!open(r).length" class="sub">예약 마감</p>
      </div>
    </li>
  </ul>
</template>
<style scoped>
.rooms { margin: 0; padding: 0; list-style: none; background: #fff; border: 1px solid var(--line); border-radius: var(--r-l); }
li { display: grid; grid-template: 'nm sl pr' auto / minmax(180px, 1fr) minmax(0, 2.2fr) auto; gap: 8px 24px; align-items: center; padding: 16px 20px; }
.photos li { grid-template: 'ph nm pr' auto 'ph sl sl' 1fr / 200px minmax(0, 1fr) auto; align-items: start; }
li + li { border-top: 1px solid var(--line-2); }
.ph { grid-area: ph; aspect-ratio: 3 / 2; overflow: hidden; border-radius: var(--r); }
.nm { grid-area: nm; } .nm a { font-size: 16px; font-weight: 700; text-decoration: none; } .nm a:hover { text-decoration: underline; text-underline-offset: 4px; } .nm p { font-size: 14px; }
.pr { grid-area: pr; display: grid; justify-items: end; gap: 4px; }
.sl { grid-area: sl; display: flex; flex-wrap: wrap; gap: 8px; }
@media (max-width: 760px) {
  li, .photos li { grid-template: 'nm' auto 'pr' auto 'sl' auto / minmax(0, 1fr); gap: 12px; padding: 16px; }
  .photos li { grid-template-areas: 'ph' 'nm' 'pr' 'sl'; } .ph { aspect-ratio: 16 / 9; }
  .pr { display: flex; flex-wrap: wrap; gap: 4px 16px; justify-content: start; }
  .nm a { display: flex; align-items: center; min-height: var(--tap); margin: -10px 0; }
  .sl { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); } .slot { min-width: 0; }
}
</style>
