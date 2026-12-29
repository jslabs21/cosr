<script setup lang="ts">
import { computed, ref } from 'vue'
import DataGrid, { type Col } from '../components/DataGrid.vue'
import Price, { type PriceInfo } from '../components/Price.vue'
import PromoLine from '../components/PromoLine.vue'
import SitePage from '../components/SitePage.vue'
import { api } from '../lib/api'
import { useLoad } from '../lib/list'
import { term } from '../lib/site'
// 요금은 관리자가 등록한 값이고, 할인 기간이면 할인된 금액을 함께 보여준다. 없는 요금은 "-"
interface Row { name: string; capacity: number; prices: Record<string, PriceInfo | null> }
const rows = ref<Row[]>([]), terms = ref<number[]>([]), promo = ref<any>(null), rule = ref<{ deposit_due_hours: number; refund_limit_hours: number }>()
const { loading, error, load } = useLoad(() => Promise.all([api.get('/prices'), api.get('/home')]), ([p, h]) => {
  promo.value = p.promo
  terms.value = p.terms
  rule.value = h
  rows.value = [
    ...p.rooms.map((r: any): Row => ({ name: r.name, capacity: r.capacity, prices: { day: r.day } })),
    ...p.grades.map((g: any): Row => ({ name: g.name, capacity: g.capacity, prices: { day: g.day, ...Object.fromEntries(g.months.map((m: any) => [`m${m.months}`, m.price])) } })),
  ]
})
const keys = computed(() => [{ key: 'day', name: '1일' }, ...(terms.value.length ? terms.value : [1, 12]).map((t) => ({ key: `m${t}`, name: term(t) }))])
const cols = computed<Col[]>(() => [{ key: 'name', name: '공간' }, { key: 'capacity', name: '정원', align: 'center', only: 'pc' }, ...keys.value.map((k): Col => ({ ...k, align: 'right' }))])
</script>
<template>
  <SitePage title="요금안내">
    <section>
      <PromoLine :promo="promo" />
      <DataGrid :cols="cols" :rows="rows" :loading="loading" :error="error" @retry="load">
        <template #capacity="{ row }">{{ row.capacity }}인</template>
        <template v-for="k in keys" :key="k.key" #[k.key]="{ row }"><Price v-if="row.prices[k.key]" :p="row.prices[k.key]!" /><template v-else>-</template></template>
      </DataGrid>
      <p class="sub small">1일은 이용일 자정까지입니다. 월별 이용에 회의실 이용료는 포함되지 않습니다.</p>
      <div class="row"><RouterLink class="btn main" to="/rooms">일별 예약하기</RouterLink><RouterLink class="btn main" to="/seats">월별 예약하기</RouterLink></div>
    </section>
    <section>
      <h2>이용 방법</h2>
      <ol>
        <li>회원가입하고 로그인합니다.</li>
        <li>일별은 날짜와 공간을, 월별은 시작일과 자리를 골라 신청합니다.</li>
        <li>안내된 계좌로 {{ rule ? `${rule.deposit_due_hours}시간 안에 ` : '' }}입금하고 [입금했어요]를 누릅니다. 기한이 지나면 신청이 자동으로 취소됩니다.</li>
        <li>입금이 확인되면 예약이 확정되고 알림이 갑니다.</li>
      </ol>
    </section>
    <section>
      <h2>취소와 환불</h2>
      <p v-if="rule">일별 예약은 이용 시작 {{ rule.refund_limit_hours }}시간 전까지 취소하면 전액 환불합니다. 그 뒤에는 환불되지 않습니다.</p>
      <p>월별 이용의 중도 해지는 직원에게 문의해 주세요.</p>
    </section>
  </SitePage>
</template>
<style scoped>
section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
ol { display: grid; gap: 8px; margin: 0; padding-left: 24px; } ol li::marker { color: var(--main); font-weight: 700; }
section :deep(td) { font-size: 15px; } section :deep(.price s) { display: block; }
@media (max-width: 760px) { section :deep(td), section :deep(th) { padding-inline: 8px; font-size: 14px; } }
</style>
