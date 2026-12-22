import { App } from '@capacitor/app'
import { isApp } from './api'

/** Android 뒤로가기: 열린 창 닫기 → 이전 화면 → 첫 화면이면 앱을 뒤로 보내기 */
export function listenBackButton() {
  if (!isApp) return
  void App.addListener('backButton', ({ canGoBack }) => {
    const top = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1)
    if (top) top.dispatchEvent(new Event('cancel', { cancelable: true })) // Modal.vue가 받아서 닫음
    else if (canGoBack) history.back()
    else void App.minimizeApp()
  })
}
