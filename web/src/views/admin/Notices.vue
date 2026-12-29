<script setup lang="ts">
import { ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import Modal from '../../components/Modal.vue'
import Pager from '../../components/Pager.vue'
import { api } from '../../lib/api'
import { useList, useYn } from '../../lib/list'
import { attempt } from '../../lib/ui'
const { rows, total, size, page, loading, error, load } = useList('/admin/notices')
const f = ref<any>(null)
async function save() { const b = f.value; if (await attempt(() => (b.notice_id ? api.put(`/admin/notices/${b.notice_id}`, b) : api.post('/admin/notices', b)), '저장했습니다.')) { f.value = null; await load() } }
</script>
<template>
  <div class="page">
    <div class="row between"><h1>공지 관리</h1><button class="btn main" @click="f = { title: '', content: '', pin_yn: 'N', use_yn: 'Y' }">공지 등록</button></div>
    <DataGrid clickable :rows="rows" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'title', name: '제목' }, { key: 'writer', name: '작성자' }, { key: 'created_at', name: '등록일' }, { key: 'use_yn', name: '게시' }]" @pick="(r) => (f = { ...r })">
      <template #title="{ row }"><span v-if="row.pin_yn === 'Y'" class="badge green">중요</span> {{ row.title }}</template>
      <template #created_at="{ row }"><span class="num">{{ row.created_at.slice(0, 10) }}</span></template>
      <template #use_yn="{ row }"><span class="badge" :class="{ green: row.use_yn === 'Y' }">{{ useYn(row.use_yn) }}</span></template>
    </DataGrid>
    <Pager v-if="!error" v-model="page" :total="total" :size="size" />
    <Modal v-if="f" :title="f.notice_id ? '공지 수정' : '공지 등록'" @close="f = null">
      <form class="stack" @submit.prevent="save">
        <label class="f">제목<input v-model="f.title" maxlength="100" required /></label>
        <label class="f">내용<small>가입한 고객 누구나 볼 수 있습니다. 출입 비밀번호는 적지 않는 것이 안전합니다.</small><textarea v-model="f.content" maxlength="5000" rows="8" required /></label>
        <div class="row"><label class="ck"><input v-model="f.pin_yn" type="checkbox" true-value="Y" false-value="N" />중요 공지(위에 고정)</label><label class="ck"><input v-model="f.use_yn" type="checkbox" true-value="Y" false-value="N" />게시</label></div>
        <button class="btn main wide">저장</button>
      </form>
    </Modal>
  </div>
</template>
