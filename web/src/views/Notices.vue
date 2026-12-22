<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import DataGrid from '../components/DataGrid.vue'
import { api } from '../lib/api'
import { attempt } from '../lib/ui'
const rows = ref<any[]>([]), loading = ref(true), router = useRouter()
void attempt(async () => { rows.value = (await api.get('/my/notices')).list; loading.value = false })
</script>
<template>
  <div class="page">
    <h1>공지사항</h1>
    <DataGrid clickable :cols="[{ key: 'title', name: '제목' }, { key: 'created_at', name: '등록일' }]" :rows="rows" :loading="loading" @pick="(r) => router.push(`/notices/${r.notice_id}`)">
      <template #title="{ row }"><span v-if="row.pin_yn === 'Y'" class="badge green">중요</span> {{ row.title }}</template>
      <template #created_at="{ row }"><span class="num">{{ row.created_at.slice(0, 10) }}</span></template>
    </DataGrid>
  </div>
</template>
