<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { PW_MIN } from '../lib/password'
import { attempt, toast } from '../lib/ui'
const auth = useAuth(), router = useRouter()
const me = reactive({ name: auth.user!.name, phone: auth.user!.phone })
const pw = reactive({ password: '', new_password: '' })
const again = ref('')
const forced = auth.user!.must_change_pw === 'Y'
const save = () => attempt(async () => { await api.put('/me', me); await auth.load() }, '저장했습니다.')
async function change() {
  if (pw.new_password !== again.value) return toast('새 비밀번호가 서로 다릅니다.', true)
  if (await attempt(async () => { await api.put('/me/password', pw); await auth.load() }, '비밀번호를 변경했습니다. 다른 기기에서는 로그아웃됩니다.')) {
    pw.password = pw.new_password = again.value = ''
    if (forced) await router.replace(auth.isStaff ? '/admin' : '/')
  }
}
</script>
<template>
  <div class="page narrow">
    <h1>내 정보</h1>
    <p v-if="forced" class="warn">관리자가 정한 비밀번호로 로그인했습니다. 새 비밀번호로 바꾼 뒤 이용할 수 있습니다.</p>
    <form v-else class="card stack" @submit.prevent="save">
      <label class="f">아이디<input :value="auth.user?.email" disabled /></label>
      <label class="f">이름<input v-model="me.name" maxlength="50" required /></label>
      <label class="f">휴대폰 번호<input v-model="me.phone" type="tel" required /></label>
      <button class="btn main">저장</button>
    </form>
    <form class="card stack" @submit.prevent="change">
      <h2>비밀번호 변경</h2>
      <label class="f">현재 비밀번호<input v-model="pw.password" type="password" autocomplete="current-password" required /></label>
      <label class="f">새 비밀번호<small>{{ PW_MIN }}자 이상</small><input v-model="pw.new_password" type="password" :minlength="PW_MIN" autocomplete="new-password" required /></label>
      <label class="f">새 비밀번호 확인<input v-model="again" type="password" autocomplete="new-password" required /></label>
      <button class="btn main">변경</button>
    </form>
  </div>
</template>
