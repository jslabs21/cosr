<script setup lang="ts">
import { nextTick, ref } from 'vue'
/**
 * 조회조건 공통 모양. 조건은 왼쪽, 검색어(main)와 [조회]는 오른쪽.
 * 휴대폰에서는 검색어와 [조회]만 보이고 나머지는 [조건 더보기]로 펼친다. count는 지금 넣은 조건 수
 */
defineProps<{ count?: number; clear?: boolean }>()
const emit = defineEmits<{ search: []; clear: [] }>()
const open = ref(false), form = ref<HTMLFormElement>()
/** 접힌 조건에 잘못된 값이 있으면 브라우저가 안내를 띄울 곳이 없어 [조회]가 그냥 막힌다. 펼친 뒤 안내를 다시 띄운다 */
function invalid() {
  if (open.value) return
  open.value = true
  void nextTick(() => form.value?.reportValidity())
}
</script>
<template>
  <form ref="form" class="card filter" :class="{ open }" @invalid.capture="invalid" @submit.prevent="emit('search')">
    <div v-if="$slots.default" class="more"><slot /></div>
    <div class="q"><slot name="main" /></div>
    <button class="btn main">조회</button>
    <button v-if="clear" type="button" class="btn clr" @click="emit('clear')">초기화</button>
    <button v-if="$slots.default" type="button" class="btn sm tg" :aria-expanded="open" @click="open = !open"><template v-if="open">조건 접기</template><template v-else>조건 더보기</template><span v-if="!open && count" class="num"> {{ count }}개 적용</span></button>
  </form>
</template>
<style scoped>
.filter { display: flex; flex-wrap: wrap; gap: 12px 16px; align-items: end; padding: 16px 20px; }
.more { display: contents; }
.more > :deep(*) { flex: 0 1 172px; }
.q { flex: 1 1 240px; max-width: 420px; }
.tg { display: none; }
@media (max-width: 760px) {
  .filter { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px 8px; padding: 16px; }
  .q { order: -2; } .btn.main { order: -1; }
  .tg { display: inline-flex; border: 0; background: none; color: var(--main); justify-self: start; margin-block: -8px -12px; padding: 0; }
  .more, .clr { display: none; }
  .open .more { display: grid; grid-column: 1 / -1; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .open .clr { display: inline-flex; }
}
</style>
