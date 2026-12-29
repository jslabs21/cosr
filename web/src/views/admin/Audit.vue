<script setup lang="ts">
import { ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import Filter from '../../components/Filter.vue'
import Pager from '../../components/Pager.vue'
import { useList } from '../../lib/list'
const q = ref(''), query = ref({ q: '' })
const { rows, total, size, page, loading, error, load } = useList('/admin/audit', query)
</script>
<template>
  <div class="page">
    <h1>작업 이력</h1>
    <Filter @search="query = { q }"><template #main><label class="f">검색<input v-model="q" placeholder="작업명, 처리한 사람" /></label></template></Filter>
    <DataGrid :rows="rows" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'created_at', name: '일시' }, { key: 'user_name', name: '처리한 사람' }, { key: 'action', name: '작업' }, { key: 'target', name: '대상' }, { key: 'detail', name: '내용' }]">
      <template #created_at="{ row }"><span class="num">{{ row.created_at }}</span></template>
      <template #target="{ row }">{{ row.target_table }} {{ row.target_id }}</template>
    </DataGrid>
    <Pager v-if="!error" v-model="page" :total="total" :size="size" />
  </div>
</template>
