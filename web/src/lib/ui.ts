import { reactive } from 'vue'

export const ui = reactive({
  toast: '' as string, toastBad: false,
  ask: null as null | { title: string; text: string; ok: string; danger: boolean; done: (v: boolean) => void },
})

let timer = 0
export function toast(text: string, bad = false) {
  ui.toast = text
  ui.toastBad = bad
  clearTimeout(timer)
  timer = window.setTimeout(() => { ui.toast = '' }, bad ? 5000 : 3000)
}

export const ask = (title: string, text = '', ok = '확인', danger = false) =>
  new Promise<boolean>((done) => { ui.ask = { title, text, ok, danger, done: (v) => { ui.ask = null; done(v) } } })

/** 버튼 처리: 오류를 알림으로 보여주고, 성공하면 true */
export async function attempt(fn: () => Promise<unknown>, okText = ''): Promise<boolean> {
  try {
    await fn()
    if (okText) toast(okText)
    return true
  } catch (e) {
    toast(e instanceof Error ? e.message : '처리하지 못했습니다.', true)
    return false
  }
}
