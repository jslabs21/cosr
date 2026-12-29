<script lang="ts">
import type { PriceInfo } from './Price.vue'
export interface Seat { space_id: number; name: string; capacity: number; description: string | null; image_path: string | null; grade_id: number; grade_name: string; product_id: number; product_name: string; price: PriceInfo; taken: number }
</script>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Modal from './Modal.vue'
import Photo from './Photo.vue'
import Price from './Price.vue'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { won } from '../lib/format'
import { attempt, toast } from '../lib/ui'
/** 등급별 자리 고르기와 신청. 일별·월별 예약이 같이 쓴다. unit은 요금 단위(1일, 1개월), when은 이용 기간 글, startHour는 화면에 보인 하루 이용권의 시작 시각 */
const p = defineProps<{ list: Seat[]; start: string; startHour?: number | null; unit: string; when: string; loading: boolean }>()
const emit = defineEmits<{ reload: [] }>()
const auth = useAuth(), router = useRouter(), route = useRoute()
const sel = ref<Seat | null>(null), depositor = ref(auth.user?.name ?? ''), busy = ref(false)
/** 등급에 등록된 사진. 없으면 개인실만 기본 사진을 쓰고 나머지는 사진 없이 보여준다 */
const photo = (g: Seat[]) => g.find((s) => s.image_path)?.image_path
const groups = computed(() => {
  const m = new Map<number, Seat[]>()
  for (const s of p.list) m.set(s.grade_id, [...(m.get(s.grade_id) ?? []), s])
  return [...m.values()]
})
function choose(s: Seat) {
  if (!auth.user) return router.push({ path: '/login', query: { next: route.fullPath } })
  if (auth.isStaff) return toast('직원 계정으로는 신청할 수 없습니다. 고객 계정으로 로그인해 주세요.', true)
  sel.value = s
}
async function submit() {
  busy.value = true
  let id = 0
  const ok = await attempt(async () => {
    id = (await api.post<{ order_id: number }>('/my/passes', { space_id: sel.value!.space_id, product_id: sel.value!.product_id, start_date: p.start, start_hour: p.startHour ?? undefined, depositor_name: depositor.value })).order_id
  })
  busy.value = false
  if (ok) await router.push(`/orders/${id}`)
  else { sel.value = null; emit('reload') }
}
</script>
<template>
  <section v-for="g in groups" :key="g[0].grade_id" class="card grade" :class="{ one: !photo(g) && g[0].capacity < 2 }">
    <div v-if="photo(g) || g[0].capacity > 1" class="ph"><Photo :path="photo(g)" fallback="/img/office.webp" :alt="g[0].grade_name" /></div>
    <div class="stack">
      <div class="row between">
        <h2>{{ g[0].grade_name }}<small class="sub">남은 자리 {{ g.filter((s) => !s.taken).length }}개</small></h2>
        <Price :p="g[0].price" :unit="unit" />
      </div>
      <div class="seats" :inert="loading">
        <button v-for="s in g" :key="s.space_id" :disabled="!!s.taken" @click="choose(s)">
          <b>{{ s.name }}</b><small>{{ s.taken ? '이용 중' : s.description || `${s.capacity}인` }}</small>
        </button>
      </div>
    </div>
  </section>
  <Modal v-if="sel" title="예약 신청" @close="sel = null">
    <form class="stack" @submit.prevent="submit">
      <dl class="kv">
        <dt>자리</dt><dd>{{ sel.name }} ({{ sel.grade_name }})</dd>
        <dt>이용 기간</dt><dd class="num">{{ when }}</dd>
        <template v-if="sel.price.discount"><dt>정가</dt><dd class="num">{{ won(sel.price.list) }}</dd><dt>할인</dt><dd class="num">-{{ won(sel.price.discount) }}</dd></template>
        <dt>입금할 금액</dt><dd class="num total">{{ won(sel.price.amount) }}</dd>
      </dl>
      <label class="f">입금자명<small>통장에 찍히는 이름과 같아야 확인이 빠릅니다.</small><input v-model="depositor" maxlength="30" required /></label>
      <slot name="note" />
      <button class="btn main wide" :disabled="busy">신청하기</button>
    </form>
  </Modal>
</template>
<style scoped>
.grade { display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 20px; }
.grade.one { grid-template-columns: minmax(0, 1fr); } h2 small { margin-left: 8px; font-size: 14px; font-weight: 400; letter-spacing: 0; }
.ph { align-self: start; aspect-ratio: 4 / 3; overflow: hidden; border-radius: var(--r); }
.seats { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; }
.seats button { display: grid; gap: 4px; padding: 12px; text-align: left; border: 1px solid var(--field); border-radius: var(--r); background: #fff; cursor: pointer; }
.seats button:hover:enabled { border-color: var(--main); background: var(--soft); }
.seats button:disabled { background: var(--off); border-color: transparent; color: var(--off-ink); cursor: default; }
.total { font-size: 20px; font-weight: 700; }
@media (max-width: 760px) { .grade { grid-template-columns: minmax(0, 1fr); } .ph { aspect-ratio: 16 / 9; } }
</style>
