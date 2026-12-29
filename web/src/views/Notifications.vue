<script setup lang="ts">
import { ref } from 'vue'
import DataGrid from '../components/DataGrid.vue'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ymdhm } from '../lib/format'
import { useLoad } from '../lib/list'
import { attempt } from '../lib/ui'
const rows = ref<any[]>([]), auth = useAuth()
const { loading, error, load } = useLoad(() => api.get('/my/notifications'), (r) => {
  rows.value = r.list
  void attempt(async () => { await api.post('/my/notifications/read'); auth.unread = 0 })
})
</script>
<template>
  <div class="page">
    <h1>알림</h1>
    <DataGrid :cols="[{ key: 'created_at', name: '일시', only: 'pc' }, { key: 'title', name: '제목', only: 'pc' }, { key: 'body', name: '내용', only: 'pc' }, { key: 'one', name: '알림', only: 'phone' }]" :rows="rows" :loading="loading" :error="error" @retry="load">
      <template #created_at="{ row }"><span class="num">{{ ymdhm(row.created_at) }}</span></template>
      <template #title="{ row }"><b v-if="!row.read_at">{{ row.title }}</b><template v-else>{{ row.title }}</template></template>
      <template #body="{ row }"><span class="body">{{ row.body }}</span></template>
      <template #one="{ row }">
        <div class="hd"><component :is="row.read_at ? 'span' : 'b'">{{ row.title }}</component><small class="num sub">{{ ymdhm(row.created_at) }}</small></div>
        <span class="sub">{{ row.body }}</span>
      </template>
    </DataGrid>
  </div>
</template>
<style scoped>
.body { display: block; min-width: 260px; white-space: normal; }
.hd { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 4px; font-size: 15px; } .hd small { flex: none; font-size: 13px; }
</style>
