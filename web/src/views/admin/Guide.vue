<script lang="ts">
import { reactive, ref } from 'vue'
// 가이드의 링크로 다른 화면에 갔다가 돌아와도 보던 상태가 남도록 컴포넌트 밖에 둔다
const f = reactive({ q: '', body: false, cat: '' })
const opened = ref(new Set<string>())
</script>
<script setup lang="ts">
import { computed, nextTick, onUnmounted } from 'vue'
import { api, isApp } from '../../lib/api'
import { fillGuide, findGuide, GUIDE, GUIDE_CATS } from '../../lib/guide'
import { menuName } from '../../lib/menu'
import { attempt } from '../../lib/ui'
/** AD-06 업무 가이드 */
const conf = ref<Record<string, string>>({})
void attempt(async () => { conf.value = Object.fromEntries((await api.get('/admin/settings')).list.map((r: any) => [r.setting_key, r.setting_value])) })
const COLORS = ['', 'green', 'amber', 'blue', '', 'green', 'amber', 'blue']
const all = computed(() => fillGuide(GUIDE, conf.value).map((t, i) => ({ ...t, no: i + 1, color: COLORS[GUIDE_CATS.indexOf(t.cat)] })))
const found = computed(() => findGuide(all.value, f.q, f.body) as typeof all.value)
const printing = ref(false) // 인쇄할 때는 조건과 관계없이 전체를 펼친다
const rows = computed(() => (printing.value ? all.value : found.value.filter((t) => !f.cat || t.cat === f.cat)))
const isOpen = (title: string) => printing.value || opened.value.has(title)
const allOpen = computed(() => rows.value.length > 0 && rows.value.every((t) => opened.value.has(t.title)))
function toggle(title: string) { if (!opened.value.delete(title)) opened.value.add(title) }
function toggleAll() { const close = allOpen.value; for (const t of rows.value) { if (close) opened.value.delete(t.title); else opened.value.add(t.title) } }
const clear = () => Object.assign(f, { q: '', body: false, cat: '' })
const after = () => { printing.value = false }
window.addEventListener('afterprint', after)
onUnmounted(() => window.removeEventListener('afterprint', after))
async function print() { printing.value = true; await nextTick(); window.print() }
</script>
<template>
  <div class="page guide">
    <div class="row between">
      <div><h1>업무 가이드</h1><p class="sub">업무별로 어떤 메뉴에서 무엇을 하는지 순서대로 정리했습니다. 줄을 누르면 자세한 순서가 펼쳐집니다.</p></div>
      <div class="row noprint"><button class="btn" :disabled="!rows.length" @click="toggleAll">{{ allOpen ? '모두 접기' : '모두 펼치기' }}</button><button v-if="!isApp" class="btn" @click="print">전체 인쇄 / PDF</button></div>
    </div>
    <div class="card stack noprint">
      <div class="row">
        <input v-model="f.q" class="q" type="search" placeholder="제목 검색 (예: 입금, 환불, 비밀번호)" aria-label="제목 검색" />
        <label class="ck"><input v-model="f.body" type="checkbox" />내용도 검색</label>
        <button class="btn" @click="clear">초기화</button>
      </div>
      <div class="row cats">
        <button class="btn sm" :class="{ main: !f.cat }" :aria-pressed="!f.cat" @click="f.cat = ''">전체 {{ found.length }}</button>
        <button v-for="c in GUIDE_CATS" :key="c" class="btn sm" :class="{ main: f.cat === c }" :aria-pressed="f.cat === c" @click="f.cat = c">{{ c }} {{ found.filter((t) => t.cat === c).length }}</button>
      </div>
    </div>
    <p>전체 <b>{{ rows.length }}</b>건</p>
    <div class="wrap">
      <table>
        <thead><tr><th class="ar" /><th class="no">번호</th><th class="cat">분류</th><th class="ti">제목</th><th class="su">내용</th><th class="st">단계</th></tr></thead>
        <tbody>
          <template v-for="t in rows" :key="t.title">
            <tr class="line" :class="{ on: isOpen(t.title) }" @click="toggle(t.title)">
              <td class="ar"><button :aria-expanded="isOpen(t.title)" :aria-label="`${t.title} 자세히`"><i /></button></td>
              <td class="no num">{{ t.no }}</td>
              <td class="cat"><span class="badge" :class="t.color">{{ t.cat }}</span></td>
              <td class="ti"><b>{{ t.title }}</b><small>{{ t.summary }}</small></td>
              <td class="su">{{ t.summary }}</td>
              <td class="st num">{{ t.steps.length }}</td>
            </tr>
            <tr v-if="isOpen(t.title)" class="more">
              <td colspan="6">
                <span class="badge" :class="t.who === '직원' ? 'green' : 'blue'">담당: {{ t.who === '직원' ? '직원, 최종관리자' : '최종관리자' }}</span>
                <ol><li v-for="(s, i) in t.steps" :key="i"><RouterLink v-if="s.to" :to="s.to">[{{ menuName(s.to) }}]</RouterLink> {{ s.text }}</li></ol>
                <div v-if="t.notes" class="note"><b>참고</b><ul><li v-for="n in t.notes" :key="n">{{ n }}</li></ul></div>
              </td>
            </tr>
          </template>
          <tr v-if="!rows.length"><td class="none" colspan="6">NO DATA</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
<style scoped>
.q { flex: 1; min-width: 200px; max-width: 420px; }
.cats { gap: 8px; }
.wrap { background: #fff; border: 1px solid var(--line); border-radius: var(--r-l); overflow: hidden; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { padding: 12px; text-align: left; border-bottom: 1px solid var(--line-2); }
th { text-align: center; background: var(--head); color: var(--sub); font-weight: 600; font-size: 13px; white-space: nowrap; }
tbody tr:last-child td { border-bottom: 0; }
.ar { width: 44px; padding-right: 0; } .no, .st { width: 56px; text-align: center; } .cat { width: 112px; text-align: center; } .ti { width: 32%; }
.ti small { display: none; }
.su { color: var(--sub); }
.line { cursor: pointer; } .line:hover { background: var(--hover); } .line.on td { border-bottom: 0; }
.ar button { display: grid; place-items: center; width: 32px; height: 32px; margin: -6px 0; padding: 0; border: 0; border-radius: var(--r-s); background: none; cursor: pointer; }
.ar i { width: 8px; height: 8px; border: solid var(--sub); border-width: 0 2px 2px 0; transform: rotate(-45deg); } .on .ar i { transform: translateY(-2px) rotate(45deg); }
.more td { padding: 4px 24px 20px 56px; background: var(--hover); }
.more ol { margin: 12px 0; padding-left: 22px; } .more ol li { padding: 4px 0; }
.more a { color: var(--main); font-weight: 600; }
.note { padding: 12px 16px; border: 1px solid #efd9ad; border-radius: var(--r); background: #fdf4e3; } .note ul { margin: 4px 0 0; padding-left: 20px; }
.none { padding: 44px; text-align: center; color: var(--sub); }
@media (max-width: 760px) {
  .no, .su, .st { display: none; } .cat { width: 1%; padding-inline: 4px 12px; } .ti { width: auto; }
  .ti small { display: block; color: var(--sub); font-size: 13px; }
  .more td { padding: 4px 16px 20px; }
}
@media print {
  .noprint { display: none; }
  .page { padding: 0; width: 100%; } .wrap { border: 0; border-radius: 0; overflow: visible; }
  .line td { border-top: 1px solid #999; } .line { break-after: avoid; } .more { break-inside: avoid; }
  .ar { display: none; }
  * { print-color-adjust: exact; }
}
</style>
