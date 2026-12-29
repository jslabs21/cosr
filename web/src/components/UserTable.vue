<script setup lang="ts">
import { ref } from 'vue'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { tel, todayKst, ymdhm } from '../lib/format'
import { PW_MIN } from '../lib/password'
import { ask, attempt } from '../lib/ui'
import DataGrid from './DataGrid.vue'
import Modal from './Modal.vue'
/** 고객·직원 목록 공통: 수정, 이용정지, 비밀번호 리셋 */
defineProps<{ rows: any[]; loading: boolean; error?: string; showRole?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const auth = useAuth()
const old = ref<any>(null), f = ref<any>(null) // 원래 값과 입력 중인 값
/** 탈퇴 처리가 끝나 개인정보가 지워진 회원 (server/lib/withdraw.ts) */
const isGone = (u: any) => u.email.startsWith('left#')
const leaving = () => f.value.status === 'LEFT' && old.value.status !== 'LEFT'
const isSelf = () => old.value.user_id === auth.user?.user_id
function edit(u: any) {
  old.value = { name: u.name, phone: u.phone, role: u.role, status: u.status, created_at: u.created_at.slice(0, 10), user_id: u.user_id, email: u.email, updated_at: u.updated_at }
  f.value = { ...old.value, password: '' }
}
async function save() {
  if (leaving()) {
    if (!(await ask('탈퇴 처리할까요?', `${old.value.name} 님의 이름, 이메일, 휴대폰 번호가 목록에서 지워지고 바로 로그아웃됩니다. 되돌릴 수 없습니다.`, '탈퇴 처리', true))) return
    if (!(await attempt(() => api.put(`/admin/users/${old.value.user_id}`, { status: 'LEFT' }), '탈퇴 처리했습니다.'))) return
    f.value = null
    return emit('changed')
  }
  const body: any = {} // 바뀐 항목만 보낸다
  for (const k of ['name', 'phone', 'role', 'status', 'created_at']) if (f.value[k] !== old.value[k]) body[k] = f.value[k]
  if (f.value.password) body.password = f.value.password
  if (body.role && !(await ask('관리유형을 바꿀까요?', `${f.value.name} 님의 메뉴와 권한이 바뀌고, 다시 로그인해야 합니다.`, '변경'))) return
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
// [오픈 전 주석] 오픈할 때 안내 문구 되돌리기: 리셋 "첫 로그인 때 본인이 새 비밀번호로 바꿉니다.", 수정 "다음 로그인 때 본인이 비밀번호를 새로 정해야 합니다."
async function reset(u: any) {
  if (!(await ask('비밀번호를 리셋할까요?', `${u.name} 님의 비밀번호가 아이디와 같은 값(${u.email})으로 바뀌고, 모든 기기에서 로그아웃됩니다.`, '리셋'))) return
  await attempt(() => api.post(`/admin/users/${u.user_id}/reset-password`), '리셋했습니다.')
  emit('changed')
}
</script>
<template>
  <DataGrid :rows="rows" :loading="loading" :error="error" @retry="emit('changed')" :cols="[{ key: 'user_id', name: 'user_id' }, ...(showRole ? [{ key: 'role', name: '관리유형' }] : []), { key: 'name', name: '이름' }, { key: 'email', name: '이메일(로그인 아이디)' }, { key: 'phone', name: '휴대폰' }, { key: 'status', name: '상태' }, { key: 'created_at', name: '가입일' }, { key: 'updated_at', name: '수정일자' }, { key: 'x', name: '관리' }]">
    <template #role="{ row }">{{ ({ ADMIN: '최종관리자', STAFF: '직원', CUSTOMER: '고객' } as any)[row.role] }}</template>
    <template #email="{ row }">{{ isGone(row) ? '-' : row.email }}</template>
    <template #phone="{ row }"><span class="num">{{ tel(row.phone) }}</span></template>
    <template #status="{ row }"><span class="badge" :class="row.status === 'ACTIVE' ? 'green' : 'red'">{{ ({ ACTIVE: '이용 중', BLOCKED: '정지', LEFT: '탈퇴' } as any)[row.status] }}</span></template>
    <template #created_at="{ row }"><span class="num">{{ row.created_at.slice(0, 10) }}</span></template>
    <template #updated_at="{ row }"><span class="num">{{ ymdhm(row.updated_at) }}</span></template>
    <template #x="{ row }"><span class="row nw"><button v-if="row.status !== 'LEFT' || (auth.isAdmin && !isGone(row))" class="btn sm" @click="edit(row)">수정</button><button v-if="row.status !== 'LEFT' && row.user_id !== auth.user?.user_id" class="btn sm" @click="reset(row)">비밀번호 리셋</button><button v-if="row.role !== 'ADMIN' && row.status !== 'LEFT'" class="btn sm" :class="{ danger: row.status === 'ACTIVE' }" @click="block(row)">{{ row.status === 'ACTIVE' ? '정지' : '정지 해제' }}</button></span></template>
  </DataGrid>
  <Modal v-if="f" title="회원 정보 수정" @close="f = null">
    <form class="stack" autocomplete="off" @submit.prevent="save">
      <div class="cols">
        <label class="f">user_id<input :value="f.user_id" disabled /></label>
        <label class="f">이메일(로그인 아이디)<input :value="f.email" disabled /></label>
        <label class="f">수정일자<input :value="ymdhm(f.updated_at)" disabled /></label>
        <label class="f">이름<input v-model="f.name" maxlength="50" required /></label>
        <label class="f">휴대폰 번호<input v-model="f.phone" type="tel" required /></label>
        <label class="f">관리유형<select v-model="f.role" :disabled="!auth.isAdmin || isSelf()"><option value="CUSTOMER">고객</option><option value="STAFF">직원</option><option value="ADMIN">최종관리자</option></select></label>
        <label class="f">상태<select v-model="f.status" :disabled="isSelf()"><option value="ACTIVE">이용 중</option><option value="BLOCKED">정지</option><option value="LEFT">탈퇴</option></select></label>
        <label class="f">가입일<input v-model="f.created_at" type="date" :max="todayKst()" required /></label>
        <label class="f">새 비밀번호<input v-model="f.password" type="password" :minlength="PW_MIN" maxlength="100" autocomplete="new-password" :placeholder="`바꿀 때만 입력 (${PW_MIN}자 이상)`" /></label>
      </div>
      <p v-if="isSelf()" class="sub small">본인의 관리유형과 상태는 바꿀 수 없습니다.</p>
      <p v-if="f.password" class="sub small">{{ isSelf() ? '저장하면 다른 기기에서는 로그아웃됩니다.' : '저장하면 모든 기기에서 로그아웃됩니다.' }}</p>
      <p v-if="leaving()" class="warn">저장하면 탈퇴 처리되고 되돌릴 수 없습니다. 이 창에서 고친 다른 항목은 저장되지 않습니다.<br />예약이나 작업 이력이 있는 회원의 정보는 따로 5년 보관하며 최종관리자만 볼 수 있습니다. 없으면 바로 지웁니다.</p>
      <button class="btn wide" :class="leaving() ? 'danger' : 'main'">{{ leaving() ? '탈퇴 처리' : '저장' }}</button>
    </form>
  </Modal>
</template>
<style scoped>.nw { flex-wrap: nowrap; }</style>
