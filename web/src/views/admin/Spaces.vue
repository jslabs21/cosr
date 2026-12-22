<script setup lang="ts">
import { ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import ImageField from '../../components/ImageField.vue'
import Modal from '../../components/Modal.vue'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { won } from '../../lib/format'
import { useYn } from '../../lib/list'
import { attempt } from '../../lib/ui'
const auth = useAuth()
const d = ref<{ list: any[]; grades: any[]; branches: any[] }>({ list: [], grades: [], branches: [] }), loading = ref(true)
const f = ref<any>(null)
const load = () => attempt(async () => { d.value = await api.get('/admin/spaces'); loading.value = false })
void load()
const add = () => { f.value = { branch_id: d.value.branches[0]?.branch_id, space_type: 'ROOM', name: '', capacity: 4, hourly_price: 3000, day_price: 30000, grade_id: d.value.grades[0]?.grade_id, image_path: null, description: '', sort_no: 0, use_yn: 'Y' } }
const edit = (r: any) => { if (auth.isAdmin) f.value = { ...r } }
async function save() {
  const b = { ...f.value }
  if (b.day_price === '') b.day_price = null
  if (await attempt(() => (b.space_id ? api.put(`/admin/spaces/${b.space_id}`, b) : api.post('/admin/spaces', b)), '저장했습니다.')) { f.value = null; await load() }
}
</script>
<template>
  <div class="page">
    <div class="row between"><h1>공간 관리</h1><button v-if="auth.isAdmin" class="btn main" @click="add">공간 등록</button></div>
    <p v-if="!auth.isAdmin" class="sub">수정은 최종관리자만 할 수 있습니다.</p>
    <DataGrid :clickable="auth.isAdmin" :loading="loading" :rows="d.list" :cols="[{ key: 'space_type', name: '종류' }, { key: 'name', name: '이름' }, { key: 'capacity', name: '정원', align: 'right' }, { key: 'hourly_price', name: '1시간', align: 'right' }, { key: 'day_price', name: '1일권', align: 'right' }, { key: 'grade_name', name: '좌석 등급' }, { key: 'image_path', name: '사진' }, { key: 'sort_no', name: '순서', align: 'right' }, { key: 'use_yn', name: '사용' }]" @pick="edit">
      <template #space_type="{ row }">{{ row.space_type === 'ROOM' ? '회의실' : '월 이용권' }}</template>
      <template #hourly_price="{ row }">{{ won(row.hourly_price) }}</template>
      <template #day_price="{ row }">{{ won(row.day_price) }}</template>
      <template #image_path="{ row }">{{ row.image_path ? '있음' : '-' }}</template>
      <template #use_yn="{ row }"><span class="badge" :class="{ green: row.use_yn === 'Y' }">{{ useYn(row.use_yn) }}</span></template>
    </DataGrid>
    <Modal v-if="f" :title="f.space_id ? '공간 수정' : '공간 등록'" @close="f = null">
      <form class="stack" @submit.prevent="save">
        <div class="cols">
          <label class="f">종류<select v-model="f.space_type" :disabled="!!f.space_id"><option value="ROOM">회의실</option><option value="SEAT">월 이용권(좌석·개인실)</option></select></label>
          <label class="f">지점<select v-model.number="f.branch_id"><option v-for="b in d.branches" :key="b.branch_id" :value="b.branch_id">{{ b.name }}</option></select></label>
          <label class="f">이름<input v-model="f.name" maxlength="50" required /></label>
          <label class="f">정원<input v-model.number="f.capacity" type="number" min="1" required /></label>
          <template v-if="f.space_type === 'ROOM'">
            <label class="f">1시간 요금(원)<input v-model.number="f.hourly_price" type="number" min="0" required /></label>
            <label class="f">1일권 요금(원)<input v-model.number="f.day_price" type="number" min="0" placeholder="비우면 판매 안 함" /></label>
          </template>
          <label v-else class="f">좌석 등급<select v-model.number="f.grade_id" required><option v-for="g in d.grades" :key="g.grade_id" :value="g.grade_id">{{ g.name }}</option></select></label>
          <label class="f">순서<input v-model.number="f.sort_no" type="number" min="0" required /></label>
          <label class="f">사용<select v-model="f.use_yn"><option value="Y">사용</option><option value="N">중지</option></select></label>
        </div>
        <label class="f">설명<input v-model="f.description" maxlength="500" /></label>
        <ImageField v-model="f.image_path" kind="space" />
        <button class="btn main wide">저장</button>
      </form>
    </Modal>
  </div>
</template>
