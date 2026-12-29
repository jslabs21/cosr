<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import LegalText from '../components/LegalText.vue'
import Modal from '../components/Modal.vue'
import { useAuth } from '../lib/auth'
import { PW_MIN } from '../lib/password'
import { attempt, toast } from '../lib/ui'
import { safeNext } from '../router'
const auth = useAuth(), router = useRouter(), route = useRoute()
const f = reactive({ email: '', password: '', name: '', phone: '', agree_terms: false, agree_privacy: false })
const view = ref<'' | 'terms' | 'privacy'>('') // 앱에서 입력한 내용이 사라지지 않게 창으로 보여준다
const adult = ref(false) // 만 14세 이상 확인. 저장하지 않고 가입 조건으로만 쓴다
const again = ref(''), busy = ref(false)
async function submit() {
  if (f.password !== again.value) return toast('비밀번호가 서로 다릅니다.', true)
  busy.value = true
  if (await attempt(() => auth.enter('/signup', f), '가입되었습니다.')) {
    await router.replace(safeNext(route.query.next) ?? '/')
  }
  busy.value = false
}
</script>
<template>
  <div class="page narrow">
    <h1>회원가입</h1>
    <form class="card stack" @submit.prevent="submit">
      <label class="f">이메일<small>로그인 아이디로 씁니다</small><input v-model="f.email" type="email" autocomplete="username" required /></label>
      <label class="f">비밀번호<small>{{ PW_MIN }}자 이상</small><input v-model="f.password" type="password" :minlength="PW_MIN" autocomplete="new-password" required /></label>
      <label class="f">비밀번호 확인<input v-model="again" type="password" autocomplete="new-password" required /></label>
      <label class="f">이름<input v-model="f.name" maxlength="50" autocomplete="name" required /></label>
      <label class="f">휴대폰 번호<input v-model="f.phone" type="tel" autocomplete="tel" required /></label>
      <div>
        <label class="ck"><input v-model="adult" type="checkbox" required />만 14세 이상입니다 (필수)</label>
        <div class="ag"><label class="ck"><input v-model="f.agree_terms" type="checkbox" required />서비스이용약관 동의 (필수)</label><button type="button" @click="view = 'terms'">보기</button></div>
        <div class="ag"><label class="ck"><input v-model="f.agree_privacy" type="checkbox" required />개인정보 수집·이용 동의 (필수)</label><button type="button" @click="view = 'privacy'">보기</button></div>
        <p class="sub small">이메일, 비밀번호, 이름, 휴대폰 번호를 회원 확인과 예약 안내에 쓰고 탈퇴할 때까지 보관합니다. 예약한 적이 있으면 탈퇴 뒤 이름, 이메일, 휴대폰 번호, 입금자명을 분리해 5년 동안 보관합니다. 동의하지 않을 수 있으며, 이 경우 가입할 수 없습니다.</p>
      </div>
      <button class="btn main wide" :disabled="busy">가입하기</button>
    </form>
    <Modal v-if="view" :title="view === 'terms' ? '서비스이용약관' : '개인정보처리방침'" @close="view = ''"><LegalText :kind="view" /></Modal>
  </div>
</template>
<style scoped>.ag { display: flex; justify-content: space-between; align-items: center; } .ag button { min-height: var(--tap); padding: 0 4px; border: 0; background: none; color: var(--sub); text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }</style>
