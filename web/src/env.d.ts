/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** Android 앱에서 쓸 서버 주소. 웹은 비워 둠 */
  readonly VITE_API_BASE?: string
  /** google-services.json을 넣고 만든 앱에서만 'Y' */
  readonly VITE_PUSH?: string
}
