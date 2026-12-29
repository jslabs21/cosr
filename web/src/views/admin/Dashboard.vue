<script setup lang="ts">
import { computed, ref } from 'vue'
import AdminOrder from '../../components/AdminOrder.vue'
import DataGrid from '../../components/DataGrid.vue'
import State from '../../components/State.vue'
import Wait from '../../components/Wait.vue'
import { api } from '../../lib/api'
import { period, tel, won, ymd, ymdhm } from '../../lib/format'
import { useLoad } from '../../lib/list'
const d = ref<any>(), pick = ref(0)
const { loading, error, load } = useLoad(() => api.get('/admin/dashboard'), (r) => { d.value = r })
/** 지금 처리할 일. 공기계 입금내역과 문의는 확인할 것이 있을 때만 */
const todo = computed(() => {
  const s = d.value.summary, since = (at: string | null) => (at ? `가장 오래된 건 ${ymdhm(at).slice(5)}` : '처리할 건이 없습니다')
  return [
    { name: '입금 확인 요청', n: s.claimed, note: since(s.claimed_oldest), to: '/admin/deposits', go: '입금 확인' },
    ...(s.deposit_open ? [{ name: '확인할 입금내역', n: s.deposit_open, note: '신청과 자동으로 연결되지 않은 입금', to: '/admin/bank-deposits', go: '내역 보기' }] : []),
    { name: '환불 대기', n: s.refund_wait, note: since(s.refund_oldest), to: '/admin/refunds', go: '환불 처리' },
    ...(s.inquiries ? [{ name: '새 문의', n: s.inquiries, note: since(s.inquiry_oldest), to: '/admin/inquiries', go: '문의 보기' }] : []),
  ]
})
</script>
<template>
  <div class="page">
    <div class="row between"><h1>대시보드</h1><span v-if="d" class="sub num">{{ ymd(d.today) }}</span></div>
    <Wait v-if="error || !d" :error="error" :rows="[180, 240]" @retry="load" />
    <template v-else>
      <div class="top">
        <section class="todo">
          <h2>지금 처리할 일</h2>
          <ul>
            <li v-for="t in todo" :key="t.to"><span>{{ t.name }}</span><b class="num" :class="{ on: t.n }">{{ t.n }}건</b><small class="num sub">{{ t.note }}</small><RouterLink class="btn sm" :to="t.to">{{ t.go }}</RouterLink></li>
          </ul>
        </section>
        <section class="card nums">
          <h2>이번 달 매출</h2>
          <p><b class="num">{{ won(d.summary.sales - d.summary.refunds) }}</b><small class="num sub">입금 {{ won(d.summary.sales) }}, 환불 {{ won(d.summary.refunds) }}</small></p>
          <dl>
            <dt>오늘 확정 예약</dt><dd class="num">{{ d.summary.today_bookings }}건</dd>
            <dt>입금 기다리는 신청</dt><dd class="num">{{ d.summary.pending }}건</dd>
            <dt>이용 중인 월 이용권</dt><dd class="num">{{ d.summary.active_passes }}건</dd>
          </dl>
        </section>
      </div>
      <h2>오늘 예약</h2>
      <DataGrid clickable :loading="loading" :rows="d.today_list" :cols="[{ key: 'period', name: '이용 시간' }, { key: 'space_name', name: '공간' }, { key: 'user_name', name: '고객' }, { key: 'user_phone', name: '연락처' }, { key: 'status', name: '상태' }]" @pick="(r: any) => (pick = r.order_id)">
        <template #period="{ row }"><span class="num">{{ period(row as any) }}</span></template>
        <template #user_phone="{ row }"><span class="num">{{ tel(row.user_phone) }}</span></template>
        <template #status="{ row }"><State :o="row as any" /></template>
      </DataGrid>
    </template>
    <AdminOrder v-if="pick" :id="pick" @close="pick = 0" @changed="load" />
  </div>
</template>
<style scoped>
.top { display: grid; grid-template-columns: minmax(0, 1.9fr) minmax(280px, 1fr); gap: 16px; }
.top h2 { font-size: 15px; letter-spacing: 0; }
.todo { background: #fff; border: 1px solid var(--line); border-radius: var(--r-l); } .todo h2 { padding: 16px 20px 12px; }
ul { margin: 0; padding: 0; list-style: none; }
li { display: grid; grid-template-columns: 136px 72px minmax(0, 1fr) auto; gap: 16px; align-items: center; padding: 12px 20px; border-top: 1px solid var(--line-2); }
li b { font-size: 22px; line-height: 1.2; letter-spacing: -.02em; color: var(--sub); font-weight: 600; } li b.on { color: var(--ink); font-weight: 700; }
small { font-size: 14px; } li .btn { min-width: 88px; }
.nums { display: grid; align-content: space-between; gap: 16px; padding-block: 16px; }
.nums p b { display: block; font-size: 28px; line-height: 1.3; letter-spacing: -.02em; } .nums p small { font-size: 13px; }
dl { display: grid; grid-template-columns: 1fr auto; gap: 4px 16px; margin: 0; } dt { color: var(--sub); } dd { margin: 0; font-weight: 600; text-align: right; }
@media (max-width: 1000px) { .top { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 760px) {
  .todo h2 { padding: 16px 16px 12px; }
  li { grid-template: 'n c b' auto 's s b' auto / minmax(0, 1fr) auto auto; gap: 0 12px; padding: 12px 16px; } li small { grid-area: s; font-size: 13px; } li .btn { grid-area: b; } li b { font-size: 20px; }
}
</style>
