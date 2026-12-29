import { ref, watch, type Ref } from 'vue'
import { api } from './api'

const msg = (e: unknown) => (e instanceof Error ? e.message : '불러오지 못했습니다.')

/**
 * 화면에 필요한 자료 조회. 여러 번 부르면 마지막 것만 반영한다.
 * 실패하면 error에 이유가 남고, 화면은 자료 대신 이유와 [다시 조회]를 보여준다 (Wait.vue, DataGrid.vue)
 */
export function useLoad<T>(get: () => Promise<T>, set: (r: T) => void) {
  const loading = ref(true), error = ref('')
  let seq = 0
  async function load() {
    const my = ++seq
    loading.value = true
    error.value = ''
    try {
      const r = await get()
      if (my === seq) set(r)
    } catch (e) {
      if (my === seq) error.value = msg(e)
    }
    if (my === seq) loading.value = false
  }
  void load()
  return { loading, error, load }
}

/** 쪽 나눔 목록 공통. 조건(query)이 바뀌면 1쪽부터 다시 조회 */
export function useList(path: string, query: Ref<Record<string, unknown>> = ref({})) {
  const rows = ref<any[]>([]), total = ref(0), size = ref(30), page = ref(1)
  const { loading, error, load } = useLoad(() => api.get(path, { ...query.value, page: page.value }), (r) => {
    total.value = r.total ?? r.list.length
    size.value = r.size ?? 30
    // 마지막 쪽의 마지막 건을 처리해 쪽이 없어졌으면 앞쪽으로 (page 감시가 다시 조회)
    const last = Math.max(1, Math.ceil(total.value / size.value))
    if (page.value > last) { page.value = last; return }
    rows.value = r.list
  })
  watch(error, (e) => { if (e) rows.value = [] }, { flush: 'sync' }) // 다시 조회하는 동안 이전 조건의 목록이 보이지 않게
  watch(page, load)
  watch(query, () => { if (page.value === 1) void load(); else page.value = 1 }, { deep: true })
  return { rows, total, size, page, loading, error, load }
}

export const useYn = (v: string) => (v === 'Y' ? '사용' : '중지')
/** datetime-local 입력값('2027-01-05T09:00')과 서버 일시 형식 변환 */
export const toInput = (s?: string | null) => (s ? s.slice(0, 16).replace(' ', 'T') : '')
export const fromInput = (s: string) => (s ? `${s.replace('T', ' ').slice(0, 16)}:00` : null)
