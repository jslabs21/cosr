<script setup lang="ts">
import { computed, ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import Filter from '../../components/Filter.vue'
import Modal from '../../components/Modal.vue'
import Pager from '../../components/Pager.vue'
import { api } from '../../lib/api'
import { tel, ymd, ymdhm } from '../../lib/format'
import { useList } from '../../lib/list'
import { attempt } from '../../lib/ui'
const q = ref(''), query = ref({ q: '' })
const { rows, total, size, page, loading, error, load } = useList('/admin/withdrawn', query)
const w = ref<any>(null)
const open = (id: number) => attempt(async () => { w.value = await api.get(`/admin/withdrawn/${id}`) })
/** 입금자명이 같은 주문끼리 묶는다 */
const names = computed(() => {
  const m = new Map<string, string[]>()
  for (const d of w.value?.depositors ?? []) m.set(d.name, [...(m.get(d.name) ?? []), d.order_id])
  return [...m]
})
</script>
<template>
  <div class="page">
    <h1>탈퇴 회원 정보</h1>
    <p class="sub">예약 분쟁이나 문의가 있을 때만 확인해 주세요. 검색하거나 정보를 열면 작업 이력에 남습니다.</p>
    <Filter @search="query = { q }"><template #main><label class="f">검색<input v-model="q" placeholder="주문 번호, user_id, 이름, 이메일, 휴대폰 번호, 입금자명" /></label></template></Filter>
    <DataGrid :rows="rows" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'user_id', name: 'user_id' }, { key: 'role', name: '관리유형' }, { key: 'orders', name: '주문 수', align: 'right' }, { key: 'left_at', name: '탈퇴일시' }, { key: 'delete_at', name: '삭제 예정일' }, { key: 'x', name: '관리' }]">
      <template #role="{ row }">{{ ({ ADMIN: '최종관리자', STAFF: '직원', CUSTOMER: '고객' } as any)[row.role] }}</template>
      <template #left_at="{ row }"><span class="num">{{ ymdhm(row.left_at) }}</span></template>
      <template #delete_at="{ row }"><span class="num">{{ ymd(row.delete_at) }}</span></template>
      <template #x="{ row }"><button class="btn sm" @click="open(row.user_id)">정보 보기</button></template>
    </DataGrid>
    <Pager v-if="!error" v-model="page" :total="total" :size="size" />
    <p class="sub small">탈퇴한 날부터 5년이 지나면 자동으로 삭제됩니다. 예약이나 작업 이력이 없는 회원은 탈퇴할 때 바로 지워 여기에 없습니다.</p>

    <Modal v-if="w" title="탈퇴 회원 정보" small @close="w = null">
      <dl class="kv">
        <dt>user_id</dt><dd class="num">{{ w.user_id }}</dd>
        <dt>이름</dt><dd>{{ w.name }}</dd>
        <dt>이메일</dt><dd class="mail">{{ w.email }}</dd>
        <dt>휴대폰</dt><dd class="num">{{ tel(w.phone) }}</dd>
        <template v-if="names.length"><dt>입금자명</dt><dd><div v-for="[name, ids] in names" :key="name">{{ name }} <span class="sub small">주문 {{ ids.join(', ') }}</span></div></dd></template>
        <dt>탈퇴일시</dt><dd class="num">{{ ymdhm(w.left_at) }}</dd>
        <dt>삭제 예정일</dt><dd class="num">{{ ymd(w.delete_at) }}</dd>
      </dl>
      <button class="btn wide" @click="w = null">닫기</button>
    </Modal>
  </div>
</template>
<style scoped>.mail { overflow-wrap: anywhere; }</style>
