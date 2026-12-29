<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { findAddress, loadMaps, mapBlocked } from '../lib/navermap'
// 지도를 그리지 못하면 자리째 숨겨, 아래의 주소와 버튼만 남긴다
const p = defineProps<{ mapId: string; address: string; name: string }>()
const box = ref<HTMLElement>()
const failed = ref(false)
// 네이버 기본 핀은 그림을 못 받으면 끝없이 다시 요청하므로, 그림 파일이 필요 없는 핀을 쓴다
const PIN = '<svg width="36" height="44" viewBox="0 0 36 44" style="display:block"><path d="M18 1C8.6 1 1 8.6 1 18c0 12 17 25 17 25s17-13 17-25C35 8.6 27.4 1 18 1Z" fill="var(--main)" stroke="#fff" stroke-width="2"/><circle cx="18" cy="18" r="6" fill="#fff"/></svg>'
let map: { destroy(): void } | undefined
let left = false
onMounted(async () => {
  try {
    const maps = await loadMaps(p.mapId)
    const center = await findAddress(maps, p.address)
    if (left || !box.value) return
    // 휠은 페이지를 내리는 데 쓰고, 확대는 지도 안의 버튼으로 한다
    map = new maps.Map(box.value, { center, zoom: 16, scrollWheel: false, zoomControl: true })
    new maps.Marker({ position: center, map, title: p.name, icon: { content: PIN, anchor: { x: 18, y: 44 } } })
  } catch { failed.value = true }
})
onBeforeUnmount(() => { left = true; map?.destroy() })
</script>
<template>
  <div v-if="!failed && !mapBlocked" ref="box" class="map" role="region" :aria-label="`${name} 지도`" />
</template>
<style scoped>.map { height: 360px; border-radius: var(--r); background: var(--gray-bg); overflow: hidden; } @media (max-width: 960px) { .map { height: 260px; } }</style>
