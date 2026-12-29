<script setup lang="ts">
/** 인원 조건. 첫 화면과 일별 예약이 같이 쓴다. 빈 값은 상관없음 */
const people = defineModel<number | ''>({ required: true })
</script>
<template>
  <label class="f">인원<select v-model="people"><option value="">상관없음</option><option v-for="n in 20" :key="n" :value="n">{{ n }}명</option></select></label>
</template>
