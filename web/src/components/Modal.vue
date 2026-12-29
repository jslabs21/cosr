<script setup lang="ts">
import { onMounted, ref } from 'vue'
import Icon from './Icon.vue'
// 파일 선택창을 닫을 때 생기는 cancel 이벤트가 올라와 창이 닫히지 않도록 .self 사용
defineProps<{ title: string; small?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const el = ref<HTMLDialogElement>()
onMounted(() => el.value?.showModal())
</script>

<template>
  <dialog ref="el" :class="{ small }" :aria-label="title" @cancel.self.prevent="emit('close')">
    <header><h2>{{ title }}</h2><button aria-label="닫기" @click="emit('close')"><Icon name="close" /></button></header>
    <div class="body stack"><slot /></div>
  </dialog>
</template>

<style scoped>
dialog { width: min(640px, calc(100vw - 24px)); max-height: calc(100dvh - 32px); padding: 0; border: 0; border-radius: var(--r-l); color: var(--ink); }
dialog.small { width: min(400px, calc(100vw - 32px)); }
dialog::backdrop { background: rgb(20 25 22 / .5); }
header { position: sticky; top: 0; z-index: 1; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 16px 20px 8px; background: #fff; }
header button { display: grid; place-items: center; flex: none; width: var(--tap); height: var(--tap); margin: -4px -8px -4px 0; padding: 0; border: 0; border-radius: var(--r); background: none; cursor: pointer; color: var(--sub); }
header button:hover { background: var(--bg); }
.body { padding: 8px 20px 20px; }
</style>
