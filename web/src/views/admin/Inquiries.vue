<script setup lang="ts">
import { reactive, ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import Filter from '../../components/Filter.vue'
import Modal from '../../components/Modal.vue'
import Pager from '../../components/Pager.vue'
import { api } from '../../lib/api'
import { tel, ymd, ymdhm } from '../../lib/format'
import { useList } from '../../lib/list'
import { attempt } from '../../lib/ui'
const KIND: Record<string, string> = { BOOKING: '예약상담', FRANCHISE: '가맹문의', ETC: '기타문의' }
const f = reactive({ status: 'NEW', kind: '', q: '' }), query = ref<Record<string, unknown>>({ ...f })
const search = () => { query.value = { ...f } }
const { rows, total, size, page, loading, error, load } = useList('/admin/inquiries', query)
const o = ref<any>(null), busy = ref(false)
async function save(status: string) {
  busy.value = true
  if (await attempt(() => api.put(`/admin/inquiries/${o.value.inquiry_id}`, { status, memo: o.value.memo, old_status: o.value.status, old_handled_at: o.value.handled_at }), status === 'DONE' ? '완료로 저장했습니다.' : '저장했습니다.')) o.value = null // 실패하면 적은 메모가 사라지지 않게 창을 그대로 둔다
  await load()
  busy.value = false
}
</script>
<template>
  <div class="page">
    <h1>문의 관리</h1>
    <Filter :count="[f.status, f.kind].filter(Boolean).length" @search="search">
      <label class="f">상태<select v-model="f.status" @change="search"><option value="">전체</option><option value="NEW">처리 전</option><option value="DONE">완료</option></select></label>
      <label class="f">종류<select v-model="f.kind" @change="search"><option value="">전체</option><option v-for="(name, k) in KIND" :key="k" :value="k">{{ name }}</option></select></label>
      <template #main><label class="f">검색<input v-model="f.q" placeholder="이름, 연락처, 이메일, 지역, 제목" /></label></template>
    </Filter>
    <DataGrid clickable :rows="rows" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'created_at', name: '접수일시' }, { key: 'kind', name: '종류' }, { key: 'name', name: '이름' }, { key: 'phone', name: '연락처' }, { key: 'hope_date', name: '희망일' }, { key: 'region', name: '희망 지역' }, { key: 'title', name: '제목' }, { key: 'status', name: '상태' }]" @pick="(r) => (o = { ...r })">
      <template #created_at="{ row }"><span class="num">{{ ymdhm(row.created_at) }}</span></template>
      <template #kind="{ row }">{{ KIND[row.kind] }}</template>
      <template #phone="{ row }"><span class="num">{{ tel(row.phone) }}</span></template>
      <template #hope_date="{ row }"><span class="num">{{ ymd(row.hope_date) }}</span></template>
      <template #title="{ row }"><span class="cut">{{ row.title ?? '-' }}</span></template>
      <template #status="{ row }"><span class="badge" :class="row.status === 'NEW' ? 'amber' : 'gray'">{{ row.status === 'NEW' ? '처리 전' : '완료' }}</span></template>
    </DataGrid>
    <Pager v-if="!error" v-model="page" :total="total" :size="size" />
    <p class="sub small">접수일부터 1년이 지난 문의는 자동으로 삭제됩니다.</p>

    <Modal v-if="o" :title="KIND[o.kind]" @close="o = null">
      <dl class="kv">
        <dt>접수</dt><dd class="num">{{ ymdhm(o.created_at) }}</dd>
        <dt>이름</dt><dd>{{ o.name }}</dd>
        <dt>연락처</dt><dd><a class="num" :href="`tel:${o.phone}`">{{ tel(o.phone) }}</a></dd>
        <template v-if="o.email"><dt>이메일</dt><dd><a :href="`mailto:${o.email}`">{{ o.email }}</a></dd></template>
        <template v-if="o.hope_date"><dt>희망일</dt><dd class="num">{{ ymd(o.hope_date) }}</dd></template>
        <template v-if="o.region"><dt>희망 지역</dt><dd>{{ o.region }}</dd></template>
        <template v-if="o.title"><dt>제목</dt><dd>{{ o.title }}</dd></template>
        <template v-if="o.content"><dt>내용</dt><dd class="text">{{ o.content }}</dd></template>
        <template v-if="o.handled_at"><dt>처리</dt><dd class="num">{{ ymdhm(o.handled_at) }} {{ o.handler }}</dd></template>
      </dl>
      <form class="stack" @submit.prevent="save('DONE')">
        <label class="f">직원 메모<small>고객에게는 보이지 않습니다</small><textarea v-model="o.memo" maxlength="1000" /></label>
        <div class="row end">
          <button type="button" class="btn" :disabled="busy" @click="save(o.status)">메모 저장</button>
          <button v-if="o.status === 'NEW'" class="btn main" :disabled="busy">완료 처리</button>
          <button v-else type="button" class="btn" :disabled="busy" @click="save('NEW')">처리 전으로 되돌리기</button>
        </div>
      </form>
    </Modal>
  </div>
</template>
<style scoped>
.cut { display: inline-block; max-width: 280px; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; }
.text { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
