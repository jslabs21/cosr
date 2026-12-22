<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth } from '../lib/auth'
import { attempt, toast } from '../lib/ui'
const auth = useAuth(), router = useRouter(), route = useRoute()
const f = reactive({ email: '', password: '', name: '', phone: '' })
const again = ref(''), busy = ref(false)
async function submit() {
  if (f.password !== again.value) return toast('비밀번호가 서로 다릅니다.', true)
  busy.value = true
  if (await attempt(() => auth.enter('/signup', f), '가입되었습니다.')) {
    const next = String(route.query.next ?? '')
    await router.replace(/^\/(?![/\\])/.test(next) ? next : '/')
  }
  busy.value = false
}
</script>
<template>
  <div class="page narrow">
    <h1>회원가입</h1>
    <form class="card stack" @submit.prevent="submit">
      <label class="f">이메일<input v-model="f.email" type="email" autocomplete="username" required /></label>
      <label class="f">비밀번호<small>8자 이상</small><input v-model="f.password" type="password" minlength="8" autocomplete="new-password" required /></label>
      <label class="f">비밀번호 확인<input v-model="again" type="password" autocomplete="new-password" required /></label>
      <label class="f">이름<input v-model="f.name" maxlength="50" autocomplete="name" required /></label>
      <label class="f">휴대폰 번호<input v-model="f.phone" type="tel" autocomplete="tel" required /></label>
      <button class="btn main wide" :disabled="busy">가입하기</button>
    </form>
  </div>
</template>
