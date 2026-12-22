<script setup lang="ts">
export interface Account { bank_name: string; account_no: string; holder_name: string }
const m = defineModel<Account>({ required: true })
</script>
<template>
  <div class="cols">
    <label class="f">은행<input v-model="m.bank_name" maxlength="30" required /></label>
    <label class="f">계좌번호<input v-model="m.account_no" inputmode="numeric" maxlength="30" autocomplete="off" required /></label>
    <label class="f">예금주<input v-model="m.holder_name" maxlength="30" required /></label>
  </div>
</template>
