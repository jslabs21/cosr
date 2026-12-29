<script setup lang="ts">
import { ref } from 'vue'
import Modal from '../../components/Modal.vue'
import UserTable from '../../components/UserTable.vue'
import { api } from '../../lib/api'
import { useList } from '../../lib/list'
import { attempt } from '../../lib/ui'
const { rows, loading, error, load } = useList('/admin/staff')
const f = ref<any>(null), temp = ref('')
async function save() { if (await attempt(async () => { temp.value = (await api.post('/admin/staff', f.value)).temp_password })) { f.value = null; await load() } }
</script>
<template>
  <div class="page">
    <div class="row between"><h1>직원 계정</h1><button class="btn main" @click="f = { name: '', email: '', phone: '' }">직원 등록</button></div>
    <UserTable show-role :rows="rows" :loading="loading" :error="error" @changed="load" />
    <Modal v-if="f" title="직원 등록" small @close="f = null">
      <form class="stack" @submit.prevent="save">
        <label class="f">이름<input v-model="f.name" maxlength="50" required /></label>
        <label class="f">아이디<small>영문 소문자·숫자 4자 이상 또는 이메일</small><input v-model="f.email" maxlength="200" autocapitalize="none" autocomplete="off" required /></label>
        <label class="f">휴대폰 번호<input v-model="f.phone" type="tel" required /></label>
        <button class="btn main wide">등록하고 임시 비밀번호 받기</button>
      </form>
    </Modal>
    <Modal v-if="temp" title="임시 비밀번호" small @close="temp = ''">
      <p>직원에게 전달해 주세요. 이 창을 닫으면 다시 볼 수 없습니다.</p><p class="pw">{{ temp }}</p><button class="btn main wide" @click="temp = ''">확인</button>
    </Modal>
  </div>
</template>
<style scoped>.pw { padding: 16px; border-radius: var(--r); background: var(--bg); font: 600 20px/1.4 ui-monospace, Consolas, monospace; text-align: center; user-select: all; }</style>
