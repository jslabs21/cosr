<script setup lang="ts">
/** 개인정보 수집·이용 안내와 동의. 가맹문의와 예약 상담이 같이 쓴다 */
defineProps<{ items: string }>()
const agree = defineModel<boolean>({ required: true })
</script>
<template>
  <div class="agree">
    <label class="ck"><input v-model="agree" type="checkbox" required />개인정보 수집·이용에 동의합니다</label>
    <details>
      <summary>내용 보기</summary>
      <dl class="kv"><dt>항목</dt><dd>{{ items }}</dd><dt>목적</dt><dd>문의 상담과 답변</dd><dt>보유 기간</dt><dd>접수일부터 1년, 지나면 자동 삭제</dd></dl>
      <p class="sub">동의하지 않을 수 있으며, 이 경우 접수할 수 없습니다.</p>
    </details>
  </div>
</template>
<style scoped>
.agree { font-size: 14px; } summary { display: inline-flex; align-items: center; min-height: var(--tap); color: var(--sub); text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }
dl { margin-bottom: 8px; grid-template-columns: auto minmax(0, 1fr); gap: 4px 12px; }
</style>
