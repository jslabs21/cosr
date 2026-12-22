<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../lib/api'
import { attempt } from '../lib/ui'
const n = ref<any>(), route = useRoute()
void attempt(async () => { n.value = await api.get(`/my/notices/${route.params.id}`) })
</script>
<template>
  <div class="page">
    <article v-if="n" class="card stack">
      <h1>{{ n.title }}</h1>
      <p class="sub num">{{ n.created_at.slice(0, 10) }}</p>
      <p class="pre">{{ n.content }}</p>
    </article>
    <div><RouterLink class="btn" to="/notices">목록</RouterLink></div>
  </div>
</template>
