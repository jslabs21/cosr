<script setup lang="ts">
import { won } from '../lib/format'
export interface PriceInfo { list: number; discount: number; amount: number }
defineProps<{ p: PriceInfo; unit?: string }>()
</script>
<template>
  <span class="price num"><s v-if="p.discount" aria-label="정가">{{ won(p.list) }}</s> <b>{{ won(p.amount) }}</b><small v-if="unit"> / {{ unit }}</small></span>
</template>
<style scoped>
.price { white-space: nowrap; } s { color: var(--sub); font-size: .86em; } b { font-size: 1.08em; } small { color: var(--sub); }
</style>
