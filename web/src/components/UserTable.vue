<script setup lang="ts">
import { ref } from 'vue'
import { api } from '../lib/api'
import { ask, attempt } from '../lib/ui'
import DataGrid from './DataGrid.vue'
import Modal from './Modal.vue'
/** 고객·직원 목록 공통: 이용정지, 임시 비밀번호 */
defineProps<{ rows: any[]; loading: boolean; staff?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const temp = ref('')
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
  <DataGrid :rows="rows" :loading="loading" :cols="[...(staff ? [{ key: 'role', name: '역할' }] : []), { key: 'name', name: '이름' }, { key: 'email', name: '이메일' }, { key: 'phone', name: '휴대폰' }, { key: 'status', name: '상태' }, { key: 'created_at', name: '가입일' }, { key: 'x', name: '관리' }]">
    <template #role="{ row }">{{ row.role === 'ADMIN' ? '최종관리자' : '직원' }}</template>
    <template #status="{ row }"><span class="badge" :class="row.status === 'ACTIVE' ? 'green' : 'red'">{{ ({ ACTIVE: '이용 중', BLOCKED: '정지', LEFT: '탈퇴' } as any)[row.status] }}</span></template>
    <template #created_at="{ row }"><span class="num">{{ row.created_at.slice(0, 10) }}</span></template>
    <template #x="{ row }"><span v-if="row.role !== 'ADMIN' && row.status !== 'LEFT'" class="row nw"><button class="btn sm" @click="reset(row)">임시 비밀번호</button><button class="btn sm" :class="{ danger: row.status === 'ACTIVE' }" @click="block(row)">{{ row.status === 'ACTIVE' ? '정지' : '정지 해제' }}</button></span><template v-else>-</template></template>
  </DataGrid>
  <Modal v-if="temp" title="임시 비밀번호" small @close="temp = ''">
    <p>본인에게만 전달해 주세요. 이 창을 닫으면 다시 볼 수 없습니다.</p>
    <p class="pw">{{ temp }}</p>
    <button class="btn main wide" @click="temp = ''">확인</button>
  </Modal>
</template>
<style scoped>.nw { flex-wrap: nowrap; } .pw { padding: 14px; border-radius: 8px; background: var(--bg); font: 600 20px/1.4 ui-monospace, Consolas, monospace; text-align: center; user-select: all; }</style>
