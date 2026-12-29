<script setup lang="ts">
import { ref } from 'vue'
import NaverMap from '../components/NaverMap.vue'
import SitePage from '../components/SitePage.vue'
import Wait from '../components/Wait.vue'
import { api, isApp } from '../lib/api'
import { useLoad } from '../lib/list'
import { attempt } from '../lib/ui'
// 주소는 관리자가 등록한 지점 정보를 그대로 보여준다
const list = ref<{ branch_id: number; name: string; address: string | null }[]>()
// 네이버 지도 Client ID. 비어 있으면 지도 없이 주소와 버튼만 보여준다.
// 앱은 로그인 토큰을 localStorage에 두고 CSP도 적용되지 않으므로, 외부 스크립트인 지도를 넣지 않는다
const mapId = ref('')
const { error, load } = useLoad(() => api.get('/home'), (r) => { list.value = r.branches ?? []; mapId.value = isApp ? '' : r.naver_map_id ?? '' })
const copy = (s: string) => attempt(() => navigator.clipboard.writeText(s), '주소를 복사했습니다.')
const q = encodeURIComponent
</script>
<template>
  <SitePage title="오시는 길">
    <Wait v-if="error || !list" :error="error" :rows="[180]" @retry="load" />
    <p v-else-if="!list.some((b) => b.address)" class="card sub">주소를 준비하고 있습니다.</p>
    <template v-else>
      <section v-for="b in list.filter((x) => x.address)" :key="b.branch_id" class="card stack">
        <h2>{{ b.name }}</h2>
        <p class="addr">{{ b.address }}</p>
        <NaverMap v-if="mapId" :map-id="mapId" :address="b.address!" :name="b.name" />
        <div class="row">
          <a class="btn main" :href="`https://map.naver.com/p/search/${q(b.address!)}`" target="_blank" rel="noopener">네이버 지도에서 보기</a>
          <a class="btn" :href="`https://map.kakao.com/?q=${q(b.address!)}`" target="_blank" rel="noopener">카카오맵에서 보기</a>
          <button class="btn" @click="copy(b.address!)">주소 복사</button>
        </div>
      </section>
    </template>
  </SitePage>
</template>
<style scoped>.addr { font-size: 18px; }</style>
