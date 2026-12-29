<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../lib/api'
import Wait from '../components/Wait.vue'
import { useLoad } from '../lib/list'
const n = ref<any>(), route = useRoute()
const { error, load } = useLoad(() => api.get(`/my/notices/${route.params.id}`), (r) => { n.value = r })
</script>
<template>
  <div class="page">
    <Wait v-if="error || !n" :error="error" :rows="[240]" @retry="load" />
    <article v-else class="card stack">
      <h1>{{ n.title }}</h1>
      <p class="sub num">{{ n.created_at.slice(0, 10) }}</p>
      <p class="pre">{{ n.content }}</p>
    </article>
    <div><RouterLink class="btn" to="/notices">목록</RouterLink></div>
  </div>
</template>
