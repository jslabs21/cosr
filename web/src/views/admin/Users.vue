<script setup lang="ts">
import { ref } from 'vue'
import Pager from '../../components/Pager.vue'
import UserTable from '../../components/UserTable.vue'
import { useList } from '../../lib/list'
const q = ref(''), query = ref({ q: '' })
const { rows, total, size, page, loading, load } = useList('/admin/users', query)
</script>
<template>
  <div class="page">
    <h1>고객 관리</h1>
    <form class="row" @submit.prevent="query = { q }"><input v-model="q" class="q" placeholder="이름, 이메일, 휴대폰 번호" aria-label="고객 검색" /><button class="btn main">조회</button></form>
    <UserTable :rows="rows" :loading="loading" @changed="load" />
    <Pager v-model="page" :total="total" :size="size" />
  </div>
</template>
<style scoped>.q { flex: 1; max-width: 360px; }</style>
