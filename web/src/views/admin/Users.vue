<script setup lang="ts">
import { reactive, ref } from 'vue'
import Filter from '../../components/Filter.vue'
import Pager from '../../components/Pager.vue'
import UserTable from '../../components/UserTable.vue'
import { useAuth } from '../../lib/auth'
import { useList } from '../../lib/list'
const auth = useAuth()
const f = reactive({ status: '', role: '', q: '' }), query = ref({ ...f })
const search = () => { query.value = { ...f } }
const { rows, total, size, page, loading, error, load } = useList('/admin/users', query)
</script>
<template>
  <div class="page">
    <h1>고객 관리</h1>
    <Filter :count="[f.status, f.role].filter(Boolean).length" @search="search">
      <label class="f">상태<select v-model="f.status" @change="search"><option value="">전체</option><option value="ACTIVE">이용 중</option><option value="BLOCKED">정지</option><option value="LEFT">탈퇴</option></select></label>
      <label v-if="auth.isAdmin" class="f">관리유형<select v-model="f.role" @change="search"><option value="">전체</option><option value="CUSTOMER">고객</option><option value="STAFF">직원</option><option value="ADMIN">최종관리자</option></select></label>
      <template #main><label class="f">검색<input v-model="f.q" placeholder="user_id, 이메일(로그인 아이디), 이름, 휴대폰 번호" /></label></template>
    </Filter>
    <UserTable :show-role="auth.isAdmin" :rows="rows" :loading="loading" :error="error" @changed="load" />
    <Pager v-if="!error" v-model="page" :total="total" :size="size" />
  </div>
</template>
