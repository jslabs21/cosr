<script setup lang="ts">
import { useRouter } from 'vue-router'
import DataGrid from '../components/DataGrid.vue'
import { useList } from '../lib/list'
const router = useRouter(), { rows, loading, error, load } = useList('/my/notices')
</script>
<template>
  <div class="page">
    <h1>공지사항</h1>
    <DataGrid clickable :cols="[{ key: 'title', name: '제목' }, { key: 'created_at', name: '등록일' }]" :rows="rows" :loading="loading" :error="error" @retry="load" @pick="(r) => router.push(`/notices/${r.notice_id}`)">
      <template #title="{ row }"><span v-if="row.pin_yn === 'Y'" class="badge green">중요</span> {{ row.title }}</template>
      <template #created_at="{ row }"><span class="num">{{ row.created_at.slice(0, 10) }}</span></template>
    </DataGrid>
  </div>
</template>
