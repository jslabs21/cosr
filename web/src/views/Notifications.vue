<script setup lang="ts">
import { ref } from 'vue'
import DataGrid from '../components/DataGrid.vue'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ymdhm } from '../lib/format'
import { attempt } from '../lib/ui'
const rows = ref<any[]>([]), loading = ref(true), auth = useAuth()
void attempt(async () => {
  rows.value = (await api.get('/my/notifications')).list
  loading.value = false
  await api.post('/my/notifications/read')
  auth.unread = 0
})
</script>
<template>
  <div class="page">
    <h1>알림</h1>
    <DataGrid :cols="[{ key: 'created_at', name: '일시' }, { key: 'title', name: '제목' }, { key: 'body', name: '내용' }]" :rows="rows" :loading="loading">
      <template #created_at="{ row }"><span class="num">{{ ymdhm(row.created_at) }}</span></template>
      <template #title="{ row }"><b v-if="!row.read_at">{{ row.title }}</b><template v-else>{{ row.title }}</template></template>
      <template #body="{ row }"><span class="body">{{ row.body }}</span></template>
    </DataGrid>
  </div>
</template>
<style scoped>.body { display: block; min-width: 260px; white-space: normal; }</style>
