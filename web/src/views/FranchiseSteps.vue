<script setup lang="ts">
import SitePage from '../components/SitePage.vue'
// 일반적인 개설 순서. 실제 운영 기준이 정해지면 바꾼다
const STEPS = [
  ['개설상담', '희망지역과 예산, 일정을 듣고 진행 방법을 안내합니다.'],
  ['상권분석', '희망지역의 수요와 주변 시설을 살펴봅니다.'],
  ['물건조사', '면적, 층, 임대 조건을 비교해 후보를 정합니다.'],
  ['계약·설계', '가맹 계약을 맺고 공간 도면을 확정합니다.'],
  ['현장시공', '확정한 도면대로 공사를 진행합니다.'],
  ['시공완료', '시설을 점검하고 가구와 장비를 들여놓습니다.'],
  ['가오픈', '예약과 입금 확인 등 실제 운영을 미리 해 봅니다.'],
  ['정식오픈', '예약을 받기 시작합니다.'],
]
</script>
<template>
  <SitePage title="가맹절차" lead="상담부터 오픈까지 여덟 단계로 진행합니다.">
    <ol><li v-for="([name, text], i) in STEPS" :key="name"><span class="num">{{ i + 1 }}</span><b>{{ name }}</b><p>{{ text }}</p></li></ol>
    <RouterLink class="btn main" to="/franchise">가맹문의 남기기</RouterLink>
  </SitePage>
</template>
<style scoped>
ol { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--line); }
li { display: grid; grid-template-columns: 32px 112px minmax(0, 1fr); gap: 4px 12px; align-items: baseline; padding: 16px 8px; border-bottom: 1px solid var(--line); }
li span { font-size: 18px; font-weight: 700; color: var(--main); } b { font-size: 16px; }
.btn { justify-self: start; }
@media (max-width: 760px) { li { grid-template-columns: 24px minmax(0, 1fr); } li p { grid-column: 2; } .btn { justify-self: stretch; } }
</style>
