<script setup lang="ts" generic="T extends Record<string, any>">
// 목록 공통 그리드. 헤더는 항상 가운데, align은 내용에만 적용. 데이터가 없어도 헤더를 보여주고 NO DATA로 안내한다.
// 칸 모양을 바꾸려면 <template #열이름="{ row }"> 슬롯 사용
defineProps<{ cols: { key: string; name: string; align?: 'right' | 'center' }[]; rows: T[]; loading?: boolean; clickable?: boolean }>()
const emit = defineEmits<{ pick: [row: T] }>()
</script>

<template>
  <div class="wrap">
    <table>
      <thead><tr><th v-for="c in cols" :key="c.key">{{ c.name }}</th></tr></thead>
      <tbody>
        <tr v-for="(row, i) in rows" :key="i" :class="{ clickable }" :tabindex="clickable ? 0 : undefined" @click="clickable && emit('pick', row)" @keydown.enter.self="clickable && emit('pick', row)">
          <td v-for="c in cols" :key="c.key" :class="[c.align, { num: c.align === 'right' }]"><slot :name="c.key" :row="row">{{ row[c.key] ?? '-' }}</slot></td>
        </tr>
        <tr v-if="!rows.length"><td class="none" :colspan="cols.length">{{ loading ? '불러오는 중' : 'NO DATA' }}</td></tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.wrap { overflow-x: auto; background: #fff; border: 1px solid var(--line); border-radius: 12px; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { padding: 11px 14px; text-align: left; white-space: nowrap; border-bottom: 1px solid #eceeeb; }
th { text-align: center; background: #f8f9f7; color: var(--sub); font-weight: 600; font-size: 13px; }
tbody tr:last-child td { border-bottom: 0; }
.right { text-align: right; } .center { text-align: center; }
.clickable { cursor: pointer; } .clickable:hover { background: #f7faf7; }
.none { padding: 44px; text-align: center; color: var(--sub); }
</style>
