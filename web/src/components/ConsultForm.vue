<script setup lang="ts">
import { reactive, ref } from 'vue'
import Agree from './Agree.vue'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useTel } from '../lib/contact'
import { tel as show, todayKst } from '../lib/format'
import { attempt } from '../lib/ui'
/** 예약 상담 접수. 바로 예약되는 것이 아니라 직원이 연락한다 */
const f = reactive({ name: useAuth().user?.name ?? '', phone: '', hope_date: '', agree: false })
const tel = useTel()
const busy = ref(false), done = ref(false)
async function submit() {
  busy.value = true
  done.value = await attempt(() => api.post('/inquiries', { kind: 'BOOKING', ...f }))
  busy.value = false
}
</script>
<template>
  <div class="wrap">
  <p v-if="done" role="status">상담 신청을 접수했습니다. 직원이 {{ f.phone }}(으)로 연락드립니다. 아직 예약된 것은 아닙니다.</p>
  <form v-else @submit.prevent="submit">
    <label class="f">이름<input v-model="f.name" autocomplete="name" maxlength="50" required /></label>
    <label class="f">연락처<input v-model="f.phone" type="tel" autocomplete="tel" maxlength="20" required /></label>
    <label class="f">이용 희망일<input v-model="f.hope_date" type="date" :min="todayKst()" required /></label>
    <Agree v-model="f.agree" items="이름, 연락처, 이용 희망일" />
    <button class="btn main wide" :disabled="busy">상담하기</button>
  </form>
  <p v-if="tel" class="tel">전화 문의 <a :href="`tel:${tel}`">{{ show(tel) }}</a></p>
  </div>
</template>
<style scoped>.wrap, form { display: grid; gap: 12px; } .tel { font-size: 14px; } .tel a { display: inline-flex; align-items: center; min-height: var(--tap); color: var(--main); font-weight: 700; }</style>
