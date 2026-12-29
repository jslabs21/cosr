<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { fileUrl } from '../lib/api'
import { todayKst } from '../lib/format'
import Modal from './Modal.vue'

export interface Popup { popup_id: number; title: string; content: string | null; image_path: string | null; link_url: string | null }
const p = defineProps<{ popups: Popup[] }>()
const router = useRouter()
const KEY = 'cosr_popup_hide' // { 팝업번호: 숨긴 날짜 }
const hidden = ref<Record<string, string>>(JSON.parse(localStorage.getItem(KEY) ?? '{}'))
const closed = ref(new Set<number>())
const cur = computed(() => p.popups.find((x) => !closed.value.has(x.popup_id) && hidden.value[x.popup_id] !== todayKst()))

function close(today: boolean) {
  if (!cur.value) return
  const id = cur.value.popup_id
  if (today) {
    const day = todayKst()
    // 지난 날짜 기록은 버린다
    hidden.value = { ...Object.fromEntries(Object.entries(hidden.value).filter(([, d]) => d === day)), [id]: day }
    localStorage.setItem(KEY, JSON.stringify(hidden.value))
  }
  closed.value = new Set([...closed.value, id])
}
function go(url: string) {
  close(false)
  if (url.startsWith('/')) void router.push(url)
  else window.open(url, '_blank', 'noopener')
}
</script>

<template>
  <Modal v-if="cur" :key="cur.popup_id" :title="cur.title" small @close="close(false)">
    <img v-if="cur.image_path" :src="fileUrl(cur.image_path)" :alt="cur.title" />
    <p v-if="cur.content" class="pre">{{ cur.content }}</p>
    <button v-if="cur.link_url" class="btn main wide" @click="go(cur.link_url)">자세히 보기</button>
    <div class="row between">
      <button class="btn sm" @click="close(true)">오늘 하루 보지 않기</button>
      <button class="btn sm" @click="close(false)">닫기</button>
    </div>
  </Modal>
</template>
<style scoped>img { width: 100%; border-radius: var(--r); }</style>
