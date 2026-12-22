import { PushNotifications } from '@capacitor/push-notifications'
import { api, isApp } from './api'

// google-services.json 없이 register()를 부르면 앱이 종료되므로, 넣고 만든 앱에서만 켠다
const enabled = isApp && import.meta.env.VITE_PUSH === 'Y'
let token = ''
let ready = false

export async function startPush() {
  if (!enabled) return
  try {
    let p = await PushNotifications.checkPermissions()
    if (p.receive === 'prompt') p = await PushNotifications.requestPermissions()
    if (p.receive !== 'granted') return
    if (!ready) {
      ready = true
      await PushNotifications.addListener('registration', (t) => { token = t.value; void api.post('/my/devices', { token }).catch(() => {}) })
      await PushNotifications.addListener('registrationError', (e) => console.error('푸시 등록 실패', e.error))
      // 알림을 누르면 알림함으로
      await PushNotifications.addListener('pushNotificationActionPerformed', () => { location.assign('/notifications') })
    }
    await PushNotifications.register()
  } catch (e) {
    console.error('푸시 설정 실패', e)
  }
}

export async function stopPush() {
  if (enabled && token) await api.del('/my/devices', { token }).catch(() => {})
}
