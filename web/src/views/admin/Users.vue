<script setup lang="ts">
import { reactive, ref } from 'vue'
import Pager from '../../components/Pager.vue'
import UserTable from '../../components/UserTable.vue'
import { useAuth } from '../../lib/auth'
import { useList } from '../../lib/list'
const auth = useAuth()
const f = reactive({ status: '', role: '', q: '' }), query = ref({ ...f })
const search = () => { query.value = { ...f } }
const { rows, total, size, page, loading, load } = useList('/admin/users', query)
</script>
<template>
  <div class="page">
    <h1>고객 관리</h1>
    <form class="row" @submit.prevent="search">
      <select v-model="f.status" class="s" aria-label="상태" @change="search"><option value="">상태 전체</option><option value="ACTIVE">이용 중</option><option value="BLOCKED">정지</option><option value="LEFT">탈퇴</option></select>
      <select v-if="auth.isAdmin" v-model="f.role" class="s" aria-label="관리유형" @change="search"><option value="">관리유형 전체</option><option value="CUSTOMER">고객</option><option value="STAFF">직원</option><option value="ADMIN">최종관리자</option></select>
      <input v-model="f.q" class="q" placeholder="user_id, 이메일(로그인 아이디), 이름, 휴대폰 번호" aria-label="회원 검색" />
      <button class="btn main">조회</button>
    </form>
    <UserTable :show-role="auth.isAdmin" :rows="rows" :loading="loading" @changed="load" />
    <Pager v-model="page" :total="total" :size="size" />
  </div>
</template>
<style scoped>.s { width: auto; min-width: 140px; } .q { flex: 1; min-width: 200px; max-width: 460px; }</style>
