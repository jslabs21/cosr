<script setup lang="ts">
import { ref } from 'vue'
import DataGrid from '../../components/DataGrid.vue'
import Modal from '../../components/Modal.vue'
import { api } from '../../lib/api'
import { todayKst } from '../../lib/format'
import { useList } from '../../lib/list'
import { attempt } from '../../lib/ui'
const { rows, loading, error, load } = useList('/admin/promotions')
const f = ref<any>(null), day = todayKst()
const state = (r: any) => (r.use_yn === 'N' ? ['중지', ''] : r.start_date > day ? ['예정', 'blue'] : r.end_date && r.end_date < day ? ['종료', ''] : ['적용 중', 'green'])
async function save() { const b = f.value; if (await attempt(() => (b.promo_id ? api.put(`/admin/promotions/${b.promo_id}`, b) : api.post('/admin/promotions', b)), '저장했습니다.')) { f.value = null; await load() } }
</script>
<template>
  <div class="page">
    <div class="row between"><h1>할인 관리</h1><button class="btn main" @click="f = { name: '오픈기념', discount_rate: 20, start_date: day, end_date: '', use_yn: 'Y' }">할인 등록</button></div>
    <p class="sub">신청일이 기간 안이면 회의실 시간제·1일권과 월 이용권 모두에 적용됩니다. 이미 신청한 금액은 바뀌지 않습니다.</p>
    <DataGrid clickable :rows="rows" :loading="loading" :error="error" @retry="load" :cols="[{ key: 'state', name: '상태' }, { key: 'name', name: '할인명' }, { key: 'discount_rate', name: '할인율', align: 'right' }, { key: 'start_date', name: '시작일' }, { key: 'end_date', name: '종료일' }]" @pick="(r) => (f = { ...r })">
      <template #state="{ row }"><span class="badge" :class="state(row)[1]">{{ state(row)[0] }}</span></template>
      <template #discount_rate="{ row }">{{ row.discount_rate }}%</template>
      <template #end_date="{ row }">{{ row.end_date ?? '미정' }}</template>
    </DataGrid>
    <Modal v-if="f" :title="f.promo_id ? '할인 수정' : '할인 등록'" @close="f = null">
      <form class="stack" @submit.prevent="save">
        <div class="cols">
          <label class="f">할인명<input v-model="f.name" maxlength="50" required /></label>
          <label class="f">할인율(%)<input v-model.number="f.discount_rate" type="number" min="1" max="99" required /></label>
          <label class="f">시작일<input v-model="f.start_date" type="date" required /></label>
          <label class="f">종료일<input v-model="f.end_date" type="date" /></label>
        </div>
        <p class="sub small">할인율은 99%까지입니다. 종료일을 비우면 중지할 때까지 계속 할인합니다.</p>
        <label class="ck"><input v-model="f.use_yn" type="checkbox" true-value="Y" false-value="N" />사용</label>
        <button class="btn main wide">저장</button>
      </form>
    </Modal>
  </div>
</template>
