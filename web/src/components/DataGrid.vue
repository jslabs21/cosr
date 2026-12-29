<script lang="ts">
/** only: 'pc' | 'phone'이면 그 폭에서만 보이는 칸. 휴대폰에서 여러 칸을 한 칸으로 접을 때 쓴다 */
export interface Col { key: string; name: string; align?: 'right' | 'center'; only?: 'pc' | 'phone' }
</script>
<script setup lang="ts" generic="T extends Record<string, any>">
// 목록 공통 그리드. 헤더는 항상 가운데, align은 내용에만 적용. 데이터가 없어도 헤더를 보여주고 NO DATA로 안내한다.
// 조회에 실패하면 NO DATA 대신 이유와 [다시 조회]를 보여준다 (0건으로 오해하지 않도록).
// 칸 모양을 바꾸려면 <template #열이름="{ row }"> 슬롯 사용
defineProps<{ cols: Col[]; rows: T[]; loading?: boolean; error?: string; clickable?: boolean }>()
const emit = defineEmits<{ pick: [row: T]; retry: [] }>()
</script>

<template>
  <div class="wrap">
    <table>
      <thead><tr><th v-for="c in cols" :key="c.key" :class="c.only">{{ c.name }}</th></tr></thead>
      <tbody>
        <tr v-if="error"><td class="none" :colspan="cols.length"><div role="alert">{{ error }}<button class="btn" @click="emit('retry')">다시 조회</button></div></td></tr>
        <template v-else>
          <tr v-for="(row, i) in rows" :key="i" :class="{ clickable }" :tabindex="clickable ? 0 : undefined" @click="clickable && emit('pick', row)" @keydown.enter.self="clickable && emit('pick', row)">
            <td v-for="c in cols" :key="c.key" :class="[c.align, c.only, { num: c.align === 'right' }]"><slot :name="c.key" :row="row">{{ row[c.key] ?? '-' }}</slot></td>
          </tr>
          <tr v-if="!rows.length"><td class="none" :colspan="cols.length"><div>{{ loading ? '불러오는 중' : 'NO DATA' }}</div></td></tr>
        </template>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.wrap { overflow-x: auto; container-type: inline-size; background: #fff; border: 1px solid var(--line); border-radius: var(--r-l); }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { padding: 12px 16px; text-align: left; white-space: nowrap; border-bottom: 1px solid var(--line-2); }
th { padding-block: 8px; text-align: center; background: var(--head); color: var(--sub); font-weight: 600; font-size: 13px; }
tbody tr:last-child td { border-bottom: 0; }
.right { text-align: right; } .center { text-align: center; }
.clickable { cursor: pointer; } .clickable:hover { background: var(--hover); } .clickable:focus-visible { outline-offset: -2px; }
.none { padding: 0; color: var(--sub); white-space: normal; }
/* 표가 화면보다 넓어도 안내는 보이는 폭의 가운데에 */
.none > div { position: sticky; left: 0; display: grid; justify-items: center; gap: 12px; width: 100cqw; padding: 44px 16px; }
.phone { display: none; }
@media (max-width: 760px) {
  th, td { padding-inline: 12px; }
  .pc { display: none; }
  .phone { display: table-cell; white-space: normal; }
}
</style>
