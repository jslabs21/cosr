<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { findAddress, loadMaps, mapBlocked } from '../lib/navermap'
// 지도를 그리지 못하면 자리째 숨겨, 아래의 주소와 버튼만 남긴다
const p = defineProps<{ mapId: string; address: string; name: string }>()
const box = ref<HTMLElement>()
const failed = ref(false)
let map: { destroy(): void } | undefined
let left = false
onMounted(async () => {
  try {
    const maps = await loadMaps(p.mapId)
    const center = await findAddress(maps, p.address)
    if (left || !box.value) return
    // 휠은 페이지를 내리는 데 쓰고, 확대는 지도 안의 버튼으로 한다
    map = new maps.Map(box.value, { center, zoom: 16, scrollWheel: false, zoomControl: true })
    new maps.Marker({ position: center, map, title: p.name })
  } catch { failed.value = true }
})
onBeforeUnmount(() => { left = true; map?.destroy() })
</script>
<template>
  <div v-if="!failed && !mapBlocked" ref="box" class="map" role="region" :aria-label="`${name} 지도`" />
</template>
<style scoped>.map { height: 360px; border-radius: var(--r); background: var(--gray-bg); overflow: hidden; } @media (max-width: 960px) { .map { height: 260px; } }</style>
