<script setup lang="ts">
import { ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import ImageField from '../../components/ImageField.vue'
import Modal from '../../components/Modal.vue'
import { api } from '../../lib/api'
import { nowKst, todayKst, ymdhm } from '../../lib/format'
import { fromInput, toInput, useList } from '../../lib/list'
import { attempt } from '../../lib/ui'
const { rows, loading, error, load } = useList('/admin/popups')
const f = ref<any>(null)
const state = (r: any) => { const n = nowKst(); return r.use_yn === 'N' ? ['중지', ''] : r.start_at > n ? ['예정', 'blue'] : r.end_at && r.end_at <= n ? ['종료', ''] : ['표시 중', 'green'] }
const edit = (r: any) => { f.value = { ...r, start_at: toInput(r.start_at), end_at: toInput(r.end_at) } }
async function save() {
  const b = { ...f.value, start_at: fromInput(f.value.start_at), end_at: fromInput(f.value.end_at) }
  if (await attempt(() => (b.popup_id ? api.put(`/admin/popups/${b.popup_id}`, b) : api.post('/admin/popups', b)), '저장했습니다.')) { f.value = null; await load() }
}
</script>
<template>
  <div class="page">
    <div class="row between"><h1>팝업 관리</h1><button class="btn main" @click="f = { title: '', content: '', image_path: null, link_url: '', start_at: `${todayKst()}T00:00`, end_at: '', sort_no: 0, use_yn: 'Y' }">팝업 등록</button></div>
    <DataGrid clickable :rows="rows" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'state', name: '상태' }, { key: 'title', name: '제목' }, { key: 'start_at', name: '시작' }, { key: 'end_at', name: '종료' }, { key: 'sort_no', name: '순서', align: 'right' }, { key: 'image_path', name: '사진' }]" @pick="edit">
      <template #state="{ row }"><span class="badge" :class="state(row)[1]">{{ state(row)[0] }}</span></template>
      <template #start_at="{ row }"><span class="num">{{ ymdhm(row.start_at) }}</span></template>
      <template #end_at="{ row }"><span class="num">{{ row.end_at ? ymdhm(row.end_at) : '계속' }}</span></template>
      <template #image_path="{ row }">{{ row.image_path ? '있음' : '-' }}</template>
    </DataGrid>
    <Modal v-if="f" :title="f.popup_id ? '팝업 수정' : '팝업 등록'" @close="f = null">
      <form class="stack" @submit.prevent="save">
        <label class="f">제목<input v-model="f.title" maxlength="100" required /></label>
        <label class="f">내용<textarea v-model="f.content" maxlength="1000" rows="4" /></label>
        <ImageField v-model="f.image_path" kind="popup" />
        <label class="f">링크<small>https:// 주소, 또는 /rooms 처럼 사이트 안의 주소</small><input v-model="f.link_url" maxlength="500" /></label>
        <div class="cols">
          <label class="f">시작<input v-model="f.start_at" type="datetime-local" required /></label>
          <label class="f">종료<input v-model="f.end_at" type="datetime-local" aria-describedby="pe" /></label>
          <label class="f">순서<input v-model.number="f.sort_no" type="number" min="0" required /></label>
        </div>
        <p id="pe" class="sub small">종료를 비우면 계속 표시합니다.</p>
        <label class="ck"><input v-model="f.use_yn" type="checkbox" true-value="Y" false-value="N" />사용</label>
        <button class="btn main wide">저장</button>
      </form>
    </Modal>
  </div>
</template>
