<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth } from '../lib/auth'
import { attempt } from '../lib/ui'
import { safeNext } from '../router'
const auth = useAuth(), router = useRouter(), route = useRoute()
const f = reactive({ email: '', password: '' })
const busy = ref(false)
async function submit() {
  busy.value = true
  if (await attempt(() => auth.enter('/login', f))) {
    await router.replace(safeNext(route.query.next) ?? (auth.isStaff ? '/admin' : '/'))
  }
  busy.value = false
}
</script>
<template>
  <div class="split">
    <img src="/img/office.webp" alt="" />
    <form class="stack" @submit.prevent="submit">
      <h1>로그인</h1>
      <label class="f">아이디 (이메일)<input v-model="f.email" autocomplete="username" autocapitalize="none" spellcheck="false" required /></label>
      <label class="f">비밀번호<input v-model="f.password" type="password" autocomplete="current-password" required /></label>
      <button class="btn main wide" :disabled="busy">로그인</button>
      <p class="sub">처음이신가요? <RouterLink :to="{ path: '/signup', query: route.query }" class="more-link join">회원가입</RouterLink></p>
      <p class="sub small">비밀번호를 잊으셨다면 직원에게 비밀번호 리셋을 요청해 주세요.</p>
    </form>
  </div>
</template>
<style scoped>
.split { display: grid; grid-template-columns: 1.3fr 1fr; min-height: calc(100dvh - 60px); background: #fff; }
.split img { width: 100%; height: 100%; min-height: 0; object-fit: cover; }
form { align-self: center; width: min(400px, 100%); margin: 0 auto; padding: 32px 24px; }
.join { display: inline-grid; place-items: center; min-height: var(--tap); padding: 0 4px; }
@media (max-width: 760px) { .split { grid-template-columns: 1fr; grid-template-rows: 150px 1fr; } form { align-self: start; } }
</style>
