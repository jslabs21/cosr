<script setup lang="ts">
import { ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import Modal from '../../components/Modal.vue'
import { api } from '../../lib/api'
import { ymdhm } from '../../lib/format'
import { useLoad } from '../../lib/list'
import { ask, attempt } from '../../lib/ui'
/** AD-05 공기계 관리: 상태 확인, 토큰 발급·폐기 */
const d = ref<any>({ list: [], mode: 'OFF', alert_min: 30 }), name = ref<string | null>(null), token = ref(''), busy = ref(false)
const MODE: Record<string, string> = { OFF: '끔', CAPTURE: '수집만', SHADOW: '맞추기만', LIVE: '자동 확정' }
const { loading, error, load } = useLoad(() => api.get('/admin/bank-devices'), (r) => { d.value = r })
async function add() {
  busy.value = true
  if (await attempt(async () => { token.value = (await api.post('/admin/bank-devices', { name: name.value })).token })) { name.value = null; await load() }
  busy.value = false
}
async function revoke(r: any) {
  const lastOne = d.value.mode === 'LIVE' && d.value.list.filter((x: any) => x.status === 'ACTIVE').length === 1
  const warn = lastOne ? '마지막 공기계입니다. 폐기하면 멈춰 둔 자동취소가 다시 시작되어, 입금했지만 확인되지 않은 예약이 취소될 수 있습니다. 폰을 바꾸려면 새 공기계를 먼저 등록해 주세요.\n\n' : ''
  if (await ask('토큰을 폐기할까요?', `${warn}${r.name}에서 보내는 입금 알림을 바로 거절합니다. 되돌릴 수 없고, 다시 쓰려면 새 토큰을 발급해야 합니다.`, '폐기', true)) { await attempt(() => api.post(`/admin/bank-devices/${r.device_id}/revoke`), '폐기했습니다.'); await load() }
}
function state(r: any): [string, string] {
  if (r.status === 'REVOKED') return ['폐기', '']
  if (!r.last_beat_at) return ['연결 전', 'amber']
  if (r.lost) return ['끊김', 'red']
  return r.listener_yn === 'N' ? ['알림 받기 꺼짐', 'red'] : ['정상', 'green']
}
</script>
<template>
  <div class="page">
    <div class="row between"><h1>공기계 관리</h1><div class="row"><button class="btn" @click="load">새로고침</button><button class="btn main" @click="name = ''">공기계 등록</button></div></div>
    <p class="sub">현재 동작: <b>{{ MODE[d.mode] }}</b>. {{ d.alert_min }}분 넘게 신호가 없으면 끊김으로 보고 직원에게 알립니다. <RouterLink to="/admin/settings">요금·운영 설정</RouterLink>에서 바꿀 수 있습니다.</p>
    <DataGrid :rows="error ? [] : d.list" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'name', name: '기기' }, { key: 'state', name: '상태' }, { key: 'last_beat_at', name: '마지막 신호' }, { key: 'last_event_at', name: '마지막 입금 알림' }, { key: 'battery', name: '배터리', align: 'right' }, { key: 'queue_cnt', name: '전송 대기', align: 'right' }, { key: 'bank_noti_cnt', name: '남은 은행 알림', align: 'right' }, { key: 'selftest_ok_at', name: '자가 점검' }, { key: 'app_ver', name: '앱' }, { key: 'token_tail', name: '토큰 끝자리' }, { key: 'act', name: '' }]">
      <template #state="{ row }"><span class="badge" :class="state(row)[1]">{{ state(row)[0] }}</span></template>
      <template #last_beat_at="{ row }"><span class="num">{{ ymdhm(row.last_beat_at) }}</span></template>
      <template #last_event_at="{ row }"><span class="num">{{ ymdhm(row.last_event_at) }}</span></template>
      <template #selftest_ok_at="{ row }"><span class="num">{{ ymdhm(row.selftest_ok_at) }}</span></template>
      <template #battery="{ row }">{{ row.battery === null ? '-' : `${row.battery}%${row.charging_yn === 'Y' ? ' 충전 중' : ''}` }}</template>
      <template #act="{ row }"><button v-if="row.status === 'ACTIVE'" class="btn sm danger" @click="revoke(row)">폐기</button></template>
    </DataGrid>
    <Modal v-if="name !== null" title="공기계 등록" small @close="name = null">
      <form class="stack" @submit.prevent="add"><label class="f">기기 이름<input v-model="name" maxlength="30" placeholder="카운터 공기계" required /></label><button class="btn main wide" :disabled="busy">등록하고 토큰 받기</button></form>
    </Modal>
    <Modal v-if="token" title="기기 토큰" small @close="token = ''">
      <p>공기계 앱에 입력해 주세요. 이 창을 닫으면 다시 볼 수 없습니다. 처음 연결한 폰에서만 쓸 수 있습니다.</p><p class="tk">{{ token }}</p><button class="btn main wide" @click="token = ''">확인</button>
    </Modal>
  </div>
</template>
<style scoped>.tk { padding: 16px; border-radius: var(--r); background: var(--bg); font: 600 15px/1.5 ui-monospace, Consolas, monospace; overflow-wrap: anywhere; user-select: all; }</style>
