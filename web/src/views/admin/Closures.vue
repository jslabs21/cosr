<script setup lang="ts">
import { ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import Modal from '../../components/Modal.vue'
import Pager from '../../components/Pager.vue'
import { api } from '../../lib/api'
import { addDays, todayKst, ymdhm } from '../../lib/format'
import { fromInput, useList } from '../../lib/list'
import { ask, attempt, toast } from '../../lib/ui'
const { rows, total, size, page, loading, error, load } = useList('/admin/closures')
const spaces = ref<any[]>([]), f = ref<any>(null)
void attempt(async () => { spaces.value = (await api.get('/admin/spaces')).list })
const add = () => { f.value = { space_id: spaces.value[0]?.space_id, start_at: `${todayKst()}T00:00`, end_at: `${addDays(todayKst(), 1)}T00:00`, reason: '' } }
async function save() {
  let n = 0
  if (!(await attempt(async () => { n = (await api.post('/admin/closures', { ...f.value, start_at: fromInput(f.value.start_at), end_at: fromInput(f.value.end_at) })).overlapped }, '등록했습니다.'))) return
  f.value = null
  await load()
  if (n) toast(`등록했습니다. 이 기간에 이미 잡힌 예약·이용권이 ${n}건 있습니다. 예약 목록에서 확인해 주세요.`, true)
}
async function del(r: any) { if (await ask('휴무를 삭제할까요?', `${r.space_name} ${ymdhm(r.start_at)} ~ ${ymdhm(r.end_at)}`, '삭제', true)) { await attempt(() => api.del(`/admin/closures/${r.closure_id}`), '삭제했습니다.'); await load() } }
</script>
<template>
  <div class="page">
    <div class="row between"><h1>휴무·점검</h1><button class="btn main" :disabled="!spaces.length" @click="add">휴무 등록</button></div>
    <DataGrid :rows="rows" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'space_name', name: '공간' }, { key: 'start_at', name: '시작' }, { key: 'end_at', name: '종료' }, { key: 'reason', name: '사유' }, { key: 'x', name: '관리' }]">
      <template #start_at="{ row }"><span class="num">{{ ymdhm(row.start_at) }}</span></template>
      <template #end_at="{ row }"><span class="num">{{ ymdhm(row.end_at) }}</span></template>
      <template #x="{ row }"><button class="btn sm danger" @click="del(row)">삭제</button></template>
    </DataGrid>
    <Pager v-if="!error" v-model="page" :total="total" :size="size" />
    <Modal v-if="f" title="휴무 등록" @close="f = null">
      <form class="stack" @submit.prevent="save">
        <label class="f">공간<select v-model.number="f.space_id"><option v-for="s in spaces" :key="s.space_id" :value="s.space_id">{{ s.name }}</option></select></label>
        <div class="cols"><label class="f">시작<input v-model="f.start_at" type="datetime-local" required /></label><label class="f">종료<input v-model="f.end_at" type="datetime-local" required /></label></div>
        <label class="f">사유<input v-model="f.reason" maxlength="200" /></label>
        <p class="sub small">하루 전체를 막으려면 종료를 다음 날 오전 12:00(0시)로 둡니다. 기간과 조금이라도 겹치는 시간은 새로 예약할 수 없습니다. 이미 잡힌 예약은 취소되지 않습니다.</p>
        <button class="btn main wide">등록</button>
      </form>
    </Modal>
  </div>
</template>
