<script setup lang="ts">
import { ref } from 'vue'
import { api } from '../lib/api'
import { tel } from '../lib/format'
import { attempt } from '../lib/ui'
/** 고객 검색 후 선택 */
const user = defineModel<{ user_id: number; name: string } | null>({ required: true })
const q = ref(''), rows = ref<any[] | null>(null)
const find = () => attempt(async () => { rows.value = (await api.get('/admin/users', { q: q.value, role: 'CUSTOMER', status: 'ACTIVE' })).list })
</script>
<template>
  <div v-if="user" class="row"><b>{{ user.name }}</b><button type="button" class="btn sm" @click="user = null">바꾸기</button></div>
  <div v-else class="stack">
    <label class="f">고객 검색<small>user_id, 이메일(로그인 아이디), 이름, 휴대폰 번호</small>
      <span class="row nowrap"><input v-model="q" @keydown.enter.prevent="find" /><button type="button" class="btn" @click="find">검색</button></span></label>
    <p v-if="rows && !rows.length" class="sub">NO DATA</p>
    <div v-if="rows" class="row"><button v-for="u in rows.slice(0, 10)" :key="u.user_id" type="button" class="btn sm" @click="user = u">{{ u.name }} {{ tel(u.phone) }}</button></div>
  </div>
</template>
<style scoped>.nowrap { flex-wrap: nowrap; }</style>
