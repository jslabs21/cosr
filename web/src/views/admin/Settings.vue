<script setup lang="ts">
import { ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import Modal from '../../components/Modal.vue'
import Wait from '../../components/Wait.vue'
import { api } from '../../lib/api'
import { won } from '../../lib/format'
import { useList, useLoad, useYn } from '../../lib/list'
import { attempt } from '../../lib/ui'
const tab = ref<'price' | 'set'>('price')
const products = useList('/admin/products'), s = ref<Record<string, string>>({})
const g = ref<any>(null), p = ref<any>(null)
const grades = ref<any[]>([]), branches = ref<any[]>([]), gradeList = useLoad(() => api.get('/admin/spaces'), (r) => { grades.value = r.grades; branches.value = r.branches.map((x: any) => ({ ...x, address: x.address ?? '' })) }), loadGrades = gradeList.load
let saved: Record<string, string> = {}
const { loading: setLoading, error: setError, load: loadSet } = useLoad(() => api.get('/admin/settings'), (r) => { saved = Object.fromEntries(r.list.map((x: any) => [x.setting_key, x.setting_value])); s.value = { ...saved } })
async function saveGrade() { const b = g.value; if (await attempt(() => (b.grade_id ? api.put(`/admin/grades/${b.grade_id}`, b) : api.post('/admin/grades', b)), '저장했습니다.')) { g.value = null; await Promise.all([loadGrades(), products.load()]) } }
async function saveProduct() { const b = p.value; if (await attempt(() => (b.product_id ? api.put(`/admin/products/${b.product_id}`, b) : api.post('/admin/products', b)), '저장했습니다.')) { p.value = null; await products.load() } }
async function saveBranch(b: any) { if (await attempt(() => api.put(`/admin/branches/${b.branch_id}`, { name: b.name, address: b.address }), '저장했습니다.')) await loadGrades() }
// v-model.number가 아닌 number 입력도 숫자로 바뀔 수 있어 문자열로 맞춘다
// 바꾼 값만 보내야 다른 사람이 그 사이 바꾼 설정을 되돌리지 않는다
const saveSet = async () => { if (await attempt(() => api.put('/admin/settings', Object.fromEntries(Object.entries(s.value).map(([k, v]) => [k, String(v)]).filter(([k, v]) => saved[k] !== v))), '저장했습니다.')) await loadSet() }
const MODES = [['OFF', '끔: 받지 않음'], ['CAPTURE', '수집만: 알림 문구 확인용'], ['SHADOW', '맞추기만: 추천까지만 하고 직원이 확정'], ['LIVE', '자동 확정: 금액과 이름이 같으면 바로 확정']]
const HOURS = Array.from({ length: 25 }, (_, h) => `${String(h).padStart(2, '0')}:00`)
</script>
<template>
  <div class="page">
    <h1>요금·운영 설정</h1>
    <div class="tabs"><button :class="{ on: tab === 'price' }" @click="tab = 'price'">좌석 요금</button><button :class="{ on: tab === 'set' }" @click="tab = 'set'">운영 설정</button></div>
    <template v-if="tab === 'price'">
      <div class="row between"><h2>좌석 등급</h2><button class="btn" @click="g = { name: '', sort_no: grades.length + 1, use_yn: 'Y' }">등급 등록</button></div>
      <DataGrid clickable :rows="gradeList.error.value ? [] : grades" :loading="gradeList.loading.value" :error="gradeList.error.value" @retry="loadGrades" :cols="[{ key: 'name', name: '등급' }, { key: 'sort_no', name: '순서', align: 'right' }]" @pick="(r) => (g = { ...r })" />
      <div class="row between"><h2>등급별 요금</h2><button class="btn" :disabled="!grades.length" @click="p = { grade_id: grades[0].grade_id, name: '', unit: 'DAY', months: 1, price: 0, use_yn: 'Y' }">요금 등록</button></div>
      <DataGrid clickable :rows="products.rows.value" :loading="products.loading.value" :error="products.error.value" @retry="products.load" :cols="[{ key: 'grade_name', name: '등급' }, { key: 'name', name: '상품명' }, { key: 'unit', name: '기간' }, { key: 'price', name: '요금', align: 'right' }, { key: 'use_yn', name: '판매' }]" @pick="(r) => (p = { ...r })">
        <template #unit="{ row }">{{ row.unit === 'DAY' ? '하루' : `${row.months}개월` }}</template>
        <template #price="{ row }">{{ won(row.price) }}</template>
        <template #use_yn="{ row }"><span class="badge" :class="{ green: row.use_yn === 'Y' }">{{ useYn(row.use_yn) }}</span></template>
      </DataGrid>
      <p class="sub small">하루 요금이 없는 등급은 월 단위로만 신청할 수 있습니다. 회의실 요금은 공간 관리에서 회의실마다 정합니다.</p>
    </template>
    <Wait v-else-if="setError || (setLoading && !s.OPEN_TIME)" :error="setError" :rows="[160, 160, 160]" @retry="loadSet" />
    <div v-else class="stack">
    <form v-for="b in branches" :key="b.branch_id" class="card stack" @submit.prevent="saveBranch(b)"><h2>지점 정보</h2>
      <div class="cols"><label class="f">지점 이름<input v-model="b.name" maxlength="50" required /></label><label class="f">주소<input v-model="b.address" maxlength="200" /></label></div>
      <div class="row between"><p class="sub small">고객 사이트의 오시는 길에 표시됩니다.</p><button class="btn">지점 저장</button></div></form>
    <form class="stack" @submit.prevent="saveSet">
      <section class="card stack"><h2>고객 문의</h2>
        <div class="cols"><label class="f">문의 전화번호<input v-model.trim="s.CONTACT_TEL" type="tel" pattern="[0-9]+(-[0-9]+)*" minlength="8" maxlength="20" title="숫자와 하이픈만 8자 이상" placeholder="031-000-0000" /></label></div>
        <p class="sub small">고객 사이트의 하단, 예약 상담, 개인정보처리방침에 표시됩니다. 비워 두면 표시하지 않습니다.</p></section>
      <section class="card stack"><h2>네이버 지도</h2>
        <div class="cols"><label class="f">Client ID<input v-model.trim="s.NAVER_MAP_ID" pattern="[A-Za-z0-9]*" maxlength="50" title="영문과 숫자만" autocapitalize="none" autocomplete="off" spellcheck="false" /></label></div>
        <p class="sub small">네이버 클라우드의 Maps에서 받은 Client ID를 넣으면 오시는 길에 지도가 나옵니다. 비워 두면 주소와 버튼만 나옵니다. 지도는 웹에서만 나오고 Android 앱에는 나오지 않습니다. Client Secret은 넣지 마세요.</p></section>
      <section class="card stack"><h2>입금 계좌</h2><p v-if="!s.BANK_ACCOUNT" class="warn">계좌번호를 저장해야 고객이 예약할 수 있습니다.</p>
        <div class="cols"><label class="f">은행<input v-model="s.BANK_NAME" maxlength="30" /></label><label class="f">계좌번호<input v-model="s.BANK_ACCOUNT" pattern="[0-9\-]*" maxlength="30" /></label><label class="f">예금주<input v-model="s.BANK_HOLDER" maxlength="30" /></label></div></section>
      <section class="card stack"><h2>예약 규칙</h2>
        <div class="cols">
          <label class="f">운영 시작<select v-model="s.OPEN_TIME"><option v-for="h in HOURS.slice(0, 24)" :key="h">{{ h }}</option></select></label>
          <label class="f">운영 종료<select v-model="s.CLOSE_TIME"><option v-for="h in HOURS.slice(1)" :key="h">{{ h }}</option></select></label>
          <label class="f">입금기한(신청 후 시간)<input v-model="s.DEPOSIT_DUE_HOURS" type="number" min="1" max="72" required /></label>
          <label class="f">전액 환불 기준(시작 전 시간)<input v-model="s.REFUND_LIMIT_HOURS" type="number" min="0" max="720" required /></label>
        </div></section>
      <section class="card stack"><h2>알림</h2>
        <div class="cols"><label class="f">이용 시작 전(분)<input v-model="s.START_REMIND_MIN" type="number" min="5" max="1440" required /></label><label class="f">이용권 만료 전(일)<input v-model="s.PASS_REMIND_DAYS" type="number" min="1" max="60" required /></label></div></section>
      <section class="card stack"><h2>공기계 입금 알림</h2>
        <label class="f">동작<select v-model="s.BANK_PUSH_MODE"><option v-for="[v, n] in MODES" :key="v" :value="v">{{ n }}</option></select></label>
        <div class="cols"><label class="f">끊김 판단(분)<input v-model="s.BANK_PUSH_ALERT_MIN" type="number" min="10" max="720" required /></label></div>
        <label class="ck"><input v-model="s.BANK_PUSH_HOLD_CANCEL" type="checkbox" true-value="Y" false-value="N" />공기계가 모두 끊긴 동안 입금기한 자동취소 멈추기</label>
        <p class="sub small">자동 확정일 때만 멈춥니다. 다시 연결되면 10분 뒤부터 취소하고, 이용 시작 시각이 지난 미입금 예약은 계속 취소합니다.</p></section>
      <div class="row end"><button class="btn main">저장</button></div>
    </form>
    </div>
    <Modal v-if="g" :title="g.grade_id ? '등급 수정' : '등급 등록'" small @close="g = null"><form class="stack" @submit.prevent="saveGrade"><label class="f">등급명<input v-model="g.name" maxlength="50" required /></label><label class="f">순서<input v-model.number="g.sort_no" type="number" min="0" required /></label><button class="btn main wide">저장</button></form></Modal>
    <Modal v-if="p" :title="p.product_id ? '요금 수정' : '요금 등록'" small @close="p = null"><form class="stack" @submit.prevent="saveProduct">
      <label class="f">등급<select v-model.number="p.grade_id"><option v-for="x in grades" :key="x.grade_id" :value="x.grade_id">{{ x.name }}</option></select></label>
      <label class="f">상품명<input v-model="p.name" maxlength="50" :placeholder="p.unit === 'DAY' ? '일반석 하루' : '일반석 1개월'" required /></label>
      <label class="f">기간 단위<small v-if="p.product_id">등록한 뒤에는 바꿀 수 없습니다</small><select v-model="p.unit" :disabled="!!p.product_id"><option value="DAY">하루</option><option value="MONTH">월</option></select></label>
      <label v-if="p.unit === 'MONTH'" class="f">개월수<small>1년은 12</small><input v-model.number="p.months" type="number" min="1" max="24" required /></label>
      <label class="f">요금(원, 할인 전)<input v-model.number="p.price" type="number" min="1" required /></label>
      <label class="ck"><input v-model="p.use_yn" type="checkbox" true-value="Y" false-value="N" />판매</label>
      <button class="btn main wide">저장</button></form></Modal>
  </div>
</template>
