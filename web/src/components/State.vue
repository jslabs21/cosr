<script setup lang="ts">
import { computed } from 'vue'
import { orderState } from '../lib/format'
const p = defineProps<{ o: { status: string; res_status: string } }>()
const s = computed(() => orderState(p.o))
</script>
<template><span class="badge" :class="s[1]">{{ s[0] }}</span></template>
