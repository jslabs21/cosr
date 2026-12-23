<script setup lang="ts">
import { ref } from 'vue'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { todayKst, ymdhm } from '../lib/format'
import { ask, attempt } from '../lib/ui'
import DataGrid from './DataGrid.vue'
import Modal from './Modal.vue'
/** 고객·직원 목록 공통: 수정, 이용정지, 임시 비밀번호 */
defineProps<{ rows: any[]; loading: boolean; staff?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const temp = ref('')
const auth = useAuth()
const old = ref<any>(null), f = ref<any>(null) // 원래 값과 입력 중인 값
const isSelf = () => old.value.user_id === auth.user?.user_id
function edit(u: any) {
  old.value = { name: u.name, phone: u.phone, role: u.role, status: u.status, created_at: u.created_at.slice(0, 10), user_id: u.user_id, email: u.email, updated_at: u.updated_at }
  f.value = { ...old.value, password: '' }
}
async function save() {
  const body: any = {} // 바뀐 항목만 보낸다
  for (const k of ['name', 'phone', 'role', 'status', 'created_at']) if (f.value[k] !== old.value[k]) body[k] = f.value[k]
  if (f.value.password) body.password = f.value.password
  if (body.role && !(await ask('역할을 바꿀까요?', `${f.value.name} 님의 메뉴와 권한이 바뀌고, 다시 로그인해야 합니다.`, '변경'))) return
  if (!(await attempt(() => api.put(`/admin/users/${old.value.user_id}`, body), '저장했습니다.'))) return
  if (isSelf()) await auth.load()
  f.value = null
  emit('changed')
}
async function block(u: any) {
  const stop = u.status === 'ACTIVE'
  if (!(await ask(stop ? '이용을 정지할까요?' : '정지를 해제할까요?', stop ? `${u.name} 님은 바로 로그아웃되고 로그인할 수 없습니다. 이미 잡힌 예약은 그대로 남습니다.` : `${u.name} 님이 다시 로그인할 수 있습니다.`, stop ? '정지' : '해제', stop))) return
  await attempt(() => api.put(`/admin/users/${u.user_id}/status`, { status: stop ? 'BLOCKED' : 'ACTIVE' }), '변경했습니다.')
  emit('changed')
}
async function reset(u: any) {
  if (!(await ask('임시 비밀번호를 발급할까요?', `${u.name} 님의 현재 비밀번호는 쓸 수 없게 됩니다. 본인이 맞는지 먼저 확인해 주세요.`, '발급'))) return
  await attempt(async () => { temp.value = (await api.post(`/admin/users/${u.user_id}/temp-password`)).temp_password })
}
</script>
<template>
  <DataGrid :rows="rows" :loading="loading" :cols="[...(staff ? [{ key: 'role', name: '역할' }] : []), { key: 'name', name: '이름' }, { key: 'email', name: '아이디' }, { key: 'phone', name: '휴대폰' }, { key: 'status', name: '상태' }, { key: 'created_at', name: '가입일' }, { key: 'updated_at', name: '수정일자' }, { key: 'x', name: '관리' }]">
    <template #role="{ row }">{{ row.role === 'ADMIN' ? '최종관리자' : '직원' }}</template>
    <template #status="{ row }"><span class="badge" :class="row.status === 'ACTIVE' ? 'green' : 'red'">{{ ({ ACTIVE: '이용 중', BLOCKED: '정지', LEFT: '탈퇴' } as any)[row.status] }}</span></template>
    <template #created_at="{ row }"><span class="num">{{ row.created_at.slice(0, 10) }}</span></template>
    <template #updated_at="{ row }"><span class="num">{{ ymdhm(row.updated_at) }}</span></template>
    <template #x="{ row }"><span class="row nw"><button v-if="auth.isAdmin || row.status !== 'LEFT'" class="btn sm" @click="edit(row)">수정</button><template v-if="row.role !== 'ADMIN' && row.status !== 'LEFT'"><button class="btn sm" @click="reset(row)">임시 비밀번호</button><button class="btn sm" :class="{ danger: row.status === 'ACTIVE' }" @click="block(row)">{{ row.status === 'ACTIVE' ? '정지' : '정지 해제' }}</button></template></span></template>
  </DataGrid>
  <Modal v-if="f" title="회원 정보 수정" @close="f = null">
    <form class="stack" autocomplete="off" @submit.prevent="save">
      <div class="cols">
        <label class="f">아이디<input :value="f.email" disabled /></label>
        <label class="f">수정일자<input :value="ymdhm(f.updated_at)" disabled /></label>
        <label class="f">이름<input v-model="f.name" maxlength="50" required /></label>
        <label class="f">휴대폰 번호<input v-model="f.phone" type="tel" required /></label>
        <label class="f">역할<select v-model="f.role" :disabled="!auth.isAdmin || isSelf()"><option value="CUSTOMER">고객</option><option value="STAFF">직원</option><option value="ADMIN">최종관리자</option></select></label>
        <label class="f">상태<select v-model="f.status" :disabled="isSelf()"><option value="ACTIVE">이용 중</option><option value="BLOCKED">정지</option><option value="LEFT">탈퇴</option></select></label>
        <label class="f">가입일<input v-model="f.created_at" type="date" :max="todayKst()" required /></label>
        <label v-if="!isSelf()" class="f">새 비밀번호<input v-model="f.password" type="password" minlength="8" maxlength="100" autocomplete="new-password" :placeholder="`바꿀 때만 입력 (${f.role === 'ADMIN' ? 12 : 8}자 이상)`" /></label>
      </div>
      <p v-if="isSelf()" class="sub small">본인의 역할과 상태는 바꿀 수 없습니다. 비밀번호는 내 정보에서 바꿔 주세요.</p>
      <p v-if="f.password" class="sub small">저장하면 모든 기기에서 로그아웃되고, 다음 로그인 때 본인이 비밀번호를 새로 정해야 합니다.</p>
      <button class="btn main wide">저장</button>
    </form>
  </Modal>
  <Modal v-if="temp" title="임시 비밀번호" small @close="temp = ''">
    <p>본인에게만 전달해 주세요. 이 창을 닫으면 다시 볼 수 없습니다.</p>
    <p class="pw">{{ temp }}</p>
    <button class="btn main wide" @click="temp = ''">확인</button>
  </Modal>
</template>
<style scoped>.nw { flex-wrap: nowrap; } .pw { padding: 14px; border-radius: 8px; background: var(--bg); font: 600 20px/1.4 ui-monospace, Consolas, monospace; text-align: center; user-select: all; }</style>
