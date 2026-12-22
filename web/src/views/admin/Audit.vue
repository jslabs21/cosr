<script setup lang="ts">
import { ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import Pager from '../../components/Pager.vue'
import { useList } from '../../lib/list'
const q = ref(''), query = ref({ q: '' })
const { rows, total, size, page, loading } = useList('/admin/audit', query)
</script>
<template>
  <div class="page">
    <h1>작업 이력</h1>
    <form class="row" @submit.prevent="query = { q }"><input v-model="q" class="q" placeholder="작업명, 처리한 사람" aria-label="이력 검색" /><button class="btn main">조회</button></form>
    <DataGrid :rows="rows" :loading="loading" :cols="[{ key: 'created_at', name: '일시' }, { key: 'user_name', name: '처리한 사람' }, { key: 'action', name: '작업' }, { key: 'target', name: '대상' }, { key: 'detail', name: '내용' }]">
      <template #created_at="{ row }"><span class="num">{{ row.created_at }}</span></template>
      <template #target="{ row }">{{ row.target_table }} {{ row.target_id }}</template>
    </DataGrid>
    <Pager v-model="page" :total="total" :size="size" />
  </div>
</template>
<style scoped>.q { flex: 1; max-width: 360px; }</style>
