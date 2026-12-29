<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import Filter from '../../components/Filter.vue'
import ImageField from '../../components/ImageField.vue'
import Modal from '../../components/Modal.vue'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { won } from '../../lib/format'
import { useLoad, useYn } from '../../lib/list'
import { attempt } from '../../lib/ui'
const auth = useAuth()
const d = ref<{ list: any[]; grades: any[]; branches: any[] }>({ list: [], grades: [], branches: [] })
const f = ref<any>(null)
const { loading, error, load } = useLoad(() => api.get('/admin/spaces'), (r) => { d.value = r })

// 조회조건. 공간은 수가 적어 전체를 받아 화면에서 거른다. 입력 중에는 거르지 않고 조회를 눌렀을 때 적용
const empty = { space_type: '', name: '', capacity: '' as number | '', hourly_price: '' as number | '', day_price: '' as number | '', grade_id: '' as number | '', image: '', use_yn: '' }
const q = reactive({ ...empty }), cond = ref({ ...empty })
const search = () => { cond.value = { ...q }; void load() }
const clear = () => { Object.assign(q, empty); search() }
const upTo = (v: number | null, max: number | '') => max === '' || (v !== null && v <= max)
const rows = computed(() => {
  const c = cond.value, name = c.name.trim().toLowerCase()
  return d.value.list.filter((r) => (!c.space_type || r.space_type === c.space_type) && r.name.toLowerCase().includes(name) &&
    (c.capacity === '' || r.capacity >= c.capacity) && upTo(r.hourly_price, c.hourly_price) && upTo(r.day_price, c.day_price) &&
    (c.grade_id === '' || r.grade_id === c.grade_id) && (!c.image || (c.image === 'Y') === !!r.image_path) && (!c.use_yn || r.use_yn === c.use_yn))
})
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
    <Filter clear :count="Object.entries(q).filter(([k, v]) => k !== 'name' && v !== '').length" @search="search" @clear="clear">
      <label class="f">종류<select v-model="q.space_type" @change="search"><option value="">전체</option><option value="ROOM">회의실</option><option value="SEAT">좌석·개인실</option></select></label>
      <label class="f">정원(명 이상)<input v-model.number="q.capacity" type="number" min="1" /></label>
      <label class="f">1시간 요금(원 이하)<input v-model.number="q.hourly_price" type="number" min="0" /></label>
      <label class="f">1일권 요금(원 이하)<input v-model.number="q.day_price" type="number" min="0" /></label>
      <label class="f">좌석 등급<select v-model="q.grade_id" @change="search"><option value="">전체</option><option v-for="g in d.grades" :key="g.grade_id" :value="g.grade_id">{{ g.name }}</option></select></label>
      <label class="f">사진<select v-model="q.image" @change="search"><option value="">전체</option><option value="Y">있음</option><option value="N">없음</option></select></label>
      <label class="f">사용<select v-model="q.use_yn" @change="search"><option value="">전체</option><option value="Y">사용</option><option value="N">중지</option></select></label>
      <template #main><label class="f">이름<input v-model="q.name" maxlength="50" /></label></template>
    </Filter>
    <DataGrid :clickable="auth.isAdmin" :loading="loading" :error="error" :rows="error ? [] : rows" @retry="load" :cols="[{ key: 'space_type', name: '종류' }, { key: 'name', name: '이름' }, { key: 'capacity', name: '정원', align: 'right' }, { key: 'hourly_price', name: '1시간', align: 'right' }, { key: 'day_price', name: '1일권', align: 'right' }, { key: 'grade_name', name: '좌석 등급' }, { key: 'image_path', name: '사진' }, { key: 'sort_no', name: '순서', align: 'right' }, { key: 'use_yn', name: '사용' }]" @pick="edit">
      <template #space_type="{ row }">{{ row.space_type === 'ROOM' ? '회의실' : '좌석·개인실' }}</template>
      <template #hourly_price="{ row }">{{ won(row.hourly_price) }}</template>
      <template #day_price="{ row }">{{ won(row.day_price) }}</template>
      <template #image_path="{ row }">{{ row.image_path ? '있음' : '-' }}</template>
      <template #use_yn="{ row }"><span class="badge" :class="{ green: row.use_yn === 'Y' }">{{ useYn(row.use_yn) }}</span></template>
    </DataGrid>
    <p v-if="!error" class="sub">전체 {{ rows.length }}건</p>
    <Modal v-if="f" :title="f.space_id ? '공간 수정' : '공간 등록'" @close="f = null">
      <form class="stack" @submit.prevent="save">
        <div class="cols">
          <label class="f">종류<select v-model="f.space_type" :disabled="!!f.space_id"><option value="ROOM">회의실</option><option value="SEAT">좌석·개인실</option></select></label>
          <label class="f">지점<select v-model.number="f.branch_id"><option v-for="b in d.branches" :key="b.branch_id" :value="b.branch_id">{{ b.name }}</option></select></label>
          <label class="f">이름<input v-model="f.name" maxlength="50" required /></label>
          <label class="f">정원<input v-model.number="f.capacity" type="number" min="1" required /></label>
          <template v-if="f.space_type === 'ROOM'">
            <label class="f">1시간 요금(원)<small>직원의 대리 예약에만 씁니다</small><input v-model.number="f.hourly_price" type="number" min="1" required /></label>
            <label class="f">1일권 요금(원)<small>비우면 고객이 예약할 수 없습니다</small><input v-model.number="f.day_price" type="number" min="1" /></label>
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
