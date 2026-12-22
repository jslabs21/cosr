import type { CapacitorConfig } from '@capacitor/cli'

// 앱 ID는 스토어에 올린 뒤에는 바꿀 수 없으므로 출시 전에 확정할 것
const config: CapacitorConfig = {
  appId: 'kr.jslab.cosr',
  appName: '공유오피스',
  webDir: 'dist-app',
  plugins: { PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] } },
  // ios: { contentInset: 'always' }, // iOS는 나중에
}
export default config
