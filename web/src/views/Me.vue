<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import Modal from '../components/Modal.vue'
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

// 회원 탈퇴. 진행 중인 예약이나 환불이 있으면 서버가 막고 이유를 알려 준다
const leaving = ref(false), leavePw = ref(''), why = ref(''), busy = ref(false)
function openLeave() { leavePw.value = why.value = ''; leaving.value = true }
async function leave() {
  busy.value = true
  why.value = ''
  try {
    await api.post('/me/withdraw', { password: leavePw.value })
    auth.clear()
    toast('탈퇴했습니다. 이용해 주셔서 감사합니다.')
    await router.replace('/')
  } catch (e) { why.value = e instanceof Error ? e.message : '탈퇴하지 못했습니다.' }
  busy.value = false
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
    <div v-if="!auth.isStaff" class="row end"><button type="button" class="btn sm" @click="openLeave">회원 탈퇴</button></div>
    <Modal v-if="leaving" title="회원 탈퇴" small @close="leaving = false">
      <form class="stack" @submit.prevent="leave">
        <p>탈퇴하면 바로 로그아웃되고, 내 예약과 이용권 내역을 다시 볼 수 없습니다. 되돌릴 수 없습니다.</p>
        <ul>
          <li>예약한 적이 있으면 이름, 이메일, 휴대폰 번호, 입금자명을 따로 옮겨 거래 분쟁 확인에만 쓰고 5년 뒤 지웁니다.</li>
          <li>예약한 적이 없으면 바로 지웁니다.</li>
          <li>진행 중인 예약이나 환불이 있으면 끝난 뒤에 탈퇴할 수 있습니다.</li>
        </ul>
        <label class="f">비밀번호<input v-model="leavePw" type="password" autocomplete="current-password" required /></label>
        <p v-if="why" class="warn" role="alert">{{ why }}</p>
        <div class="row end"><button type="button" class="btn" @click="leaving = false">닫기</button><button class="btn danger" :disabled="busy">탈퇴하기</button></div>
      </form>
    </Modal>
  </div>
</template>
<style scoped>ul { display: grid; gap: 4px; margin: 0; padding-left: 20px; }</style>
