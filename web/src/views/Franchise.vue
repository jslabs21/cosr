<script setup lang="ts">
import { reactive, ref } from 'vue'
import Agree from '../components/Agree.vue'
import SitePage from '../components/SitePage.vue'
import { api } from '../lib/api'
import { attempt } from '../lib/ui'
const f = reactive({ kind: 'FRANCHISE', name: '', phone: '', email: '', region: '', title: '', content: '', agree: false })
const busy = ref(false), done = ref(false)
async function submit() {
  busy.value = true
  done.value = await attempt(() => api.post('/inquiries', { ...f, region: f.kind === 'FRANCHISE' ? f.region : '' }))
  busy.value = false
}
</script>
<template>
  <SitePage title="가맹문의" lead="남겨 주신 내용을 확인한 뒤 휴대전화나 이메일로 답변드립니다.">
    <div v-if="done" class="card stack" role="status">
      <h2>문의를 접수했습니다</h2>
      <p>{{ f.phone }} 또는 {{ f.email }}(으)로 연락드리겠습니다.</p>
      <RouterLink class="more-link" to="/franchise/steps">가맹절차 보기</RouterLink>
    </div>
    <form v-else class="card stack" @submit.prevent="submit">
      <fieldset class="row"><legend>구분</legend>
        <label><input v-model="f.kind" type="radio" name="kind" value="FRANCHISE" />가맹문의</label>
        <label><input v-model="f.kind" type="radio" name="kind" value="ETC" />기타문의</label>
      </fieldset>
      <div class="two">
        <label class="f">이름<input v-model="f.name" autocomplete="name" maxlength="50" required /></label>
        <label class="f">휴대전화<input v-model="f.phone" type="tel" autocomplete="tel" maxlength="20" required /></label>
        <label class="f">이메일<input v-model="f.email" type="email" autocomplete="email" maxlength="200" required /></label>
        <label v-if="f.kind === 'FRANCHISE'" class="f">희망지역 (선택)<input v-model="f.region" maxlength="100" /></label>
      </div>
      <label class="f">제목 (선택)<input v-model="f.title" maxlength="100" /></label>
      <label class="f">내용 (선택)<textarea v-model="f.content" maxlength="2000" rows="6" /></label>
      <Agree v-model="f.agree" items="구분, 이름, 휴대전화, 이메일, 희망지역, 제목, 내용" />
      <button class="btn main" :disabled="busy">문의 보내기</button>
    </form>
  </SitePage>
</template>
<style scoped>
.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
fieldset { margin: 0; padding: 0; border: 0; gap: 4px 24px; } legend { padding: 0; font-size: 14px; font-weight: 600; }
fieldset label { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; cursor: pointer; } input[type=radio] { width: 18px; height: 18px; margin: 0; accent-color: var(--main); }
form > .btn { justify-self: start; padding-inline: 32px; }
@media (max-width: 760px) { .two { grid-template-columns: minmax(0, 1fr); } form > .btn { justify-self: stretch; } }
</style>
