import { ref, watch, type Ref } from 'vue'
import { api } from './api'
import { attempt } from './ui'

/** 쪽 나눔 목록 공통. 조건(query)이 바뀌면 1쪽부터 다시 조회 */
export function useList(path: string, query: Ref<Record<string, unknown>> = ref({})) {
  const rows = ref<any[]>([]), total = ref(0), size = ref(30), page = ref(1), loading = ref(false)
  let seq = 0
  async function load() {
    const my = ++seq
    loading.value = true
    await attempt(async () => {
      const r = await api.get(path, { ...query.value, page: page.value })
      if (my !== seq) return // 늦게 도착한 이전 조회는 버린다
      total.value = r.total ?? r.list.length
      size.value = r.size ?? 30
      // 마지막 쪽의 마지막 건을 처리해 쪽이 없어졌으면 앞쪽으로 (page 감시가 다시 조회)
      const last = Math.max(1, Math.ceil(total.value / size.value))
      if (page.value > last) { page.value = last; return }
      rows.value = r.list
    })
    if (my === seq) loading.value = false
  }
  watch(page, load)
  watch(query, () => { if (page.value === 1) void load(); else page.value = 1 }, { deep: true })
  void load()
  return { rows, total, size, page, loading, load }
}

export const useYn = (v: string) => (v === 'Y' ? '사용' : '중지')
/** datetime-local 입력값('2027-01-05T09:00')과 서버 일시 형식 변환 */
export const toInput = (s?: string | null) => (s ? s.slice(0, 16).replace(' ', 'T') : '')
export const fromInput = (s: string) => (s ? `${s.replace('T', ' ').slice(0, 16)}:00` : null)
