<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ConsultForm from './ConsultForm.vue'
import Icon from './Icon.vue'
import Modal from './Modal.vue'
/**
 * 예약 상담 상자. 넓은 화면은 본문 오른쪽 빈 칸에서 스크롤을 따라 움직이고, 좁은 화면은 아래 버튼을 누르면 열린다.
 * docked(상자가 자리를 차지하는지)를 App.vue가 받아 본문이 가려지지 않게 오른쪽을 비운다
 */
const docked = defineModel<boolean>('docked', { required: true })
const KEY = 'cosr_consult_closed'
const wide = matchMedia('(min-width: 1180px)')
const modal = ref(false), closed = ref(sessionStorage.getItem(KEY) === 'Y'), y = ref(0)
const fit = () => { docked.value = wide.matches && !closed.value }
const follow = () => { y.value = window.scrollY }
watch(closed, (v) => { sessionStorage.setItem(KEY, v ? 'Y' : 'N'); fit() })
const open = () => { if (wide.matches) closed.value = false; else modal.value = true }
onMounted(() => { fit(); follow(); wide.addEventListener('change', fit); addEventListener('scroll', follow, { passive: true }) })
onBeforeUnmount(() => { docked.value = false; wide.removeEventListener('change', fit); removeEventListener('scroll', follow) })
</script>
<template>
  <aside v-if="docked" class="box" :style="{ transform: `translateY(${y}px)` }" aria-label="예약 상담">
    <header><h2>예약 상담</h2><button type="button" aria-label="예약 상담 접기" @click="closed = true"><Icon name="close" /></button></header>
    <div class="in"><ConsultForm /></div>
  </aside>
  <button v-else type="button" class="fab" @click="open">예약 상담</button>
  <Modal v-if="modal" title="예약 상담" small @close="modal = false"><ConsultForm /></Modal>
</template>
<style scoped>
.box { position: absolute; z-index: 9; top: 24px; right: 24px; width: 248px; border: 1px solid var(--main); border-radius: var(--r-l); background: #fff; overflow: hidden; }
header { display: flex; justify-content: space-between; align-items: center; padding: 8px 8px 8px 16px; background: var(--main); color: #fff; } h2 { font-size: 17px; }
header button { display: grid; place-items: center; width: var(--tap); height: var(--tap); padding: 0; border: 0; border-radius: var(--r); background: none; color: #fff; cursor: pointer; } header button:hover { background: var(--main-d); } header button:focus-visible { outline-color: #fff; outline-offset: -4px; }
.in { padding: 16px; }
.fab { position: fixed; z-index: 9; right: 20px; bottom: calc(20px + env(safe-area-inset-bottom)); min-height: 48px; padding: 0 20px; border: 1px solid #fff; border-radius: 24px; background: var(--main); color: #fff; font-weight: 700; cursor: pointer; } .fab:hover { background: var(--main-d); }
@media (prefers-reduced-motion: no-preference) { .box { transition: transform .45s cubic-bezier(.2, .8, .2, 1); } }
@media print { .box, .fab { display: none; } }
</style>
