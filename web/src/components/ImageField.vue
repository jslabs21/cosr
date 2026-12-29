<script setup lang="ts">
import { ref } from 'vue'
import { fileUrl, uploadImage } from '../lib/api'
import { attempt } from '../lib/ui'
const p = defineProps<{ kind: 'space' | 'popup' }>()
const path = defineModel<string | null>({ required: true })
const busy = ref(false)
async function pick(e: Event) {
  const el = e.target as HTMLInputElement, file = el.files?.[0]
  if (!file) return
  busy.value = true
  await attempt(async () => { path.value = await uploadImage(p.kind, file) }, '사진을 올렸습니다. 저장을 눌러야 반영됩니다.')
  busy.value = false
  el.value = ''
}
</script>
<template>
  <div class="stack">
    <img v-if="path" :src="fileUrl(path)" alt="등록된 사진" />
    <label class="f">사진<small>JPG, PNG. 올릴 때 자동으로 용량을 줄입니다.</small><input type="file" accept="image/*" :disabled="busy" @change="pick" /></label>
    <div v-if="path"><button type="button" class="btn sm" @click="path = null">사진 빼기</button></div>
  </div>
</template>
<style scoped>img { max-height: 180px; border-radius: var(--r); justify-self: start; }</style>
