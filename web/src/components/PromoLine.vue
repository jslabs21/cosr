<script setup lang="ts">
/** 할인 안내. 화면마다 한 번만 글로 보여준다 */
defineProps<{ promo?: { name: string; end_date?: string | null } | null }>()
</script>
<template><p v-if="promo" class="sub num">{{ promo.name }} 적용가<template v-if="promo.end_date">, {{ promo.end_date }}까지 신청</template></p></template>
