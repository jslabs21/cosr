import { ref } from 'vue'
/** 네이버 지도(NAVER Maps API v3)에서 쓰는 부분만 적은 타입 */
interface LatLng { lat(): number; lng(): number }
interface Maps {
  LatLng: new (lat: number, lng: number) => LatLng
  Map: new (el: HTMLElement, o: Record<string, unknown>) => { destroy(): void }
  Marker: new (o: Record<string, unknown>) => unknown
  Service: { Status: { OK: unknown }; geocode(o: { query: string }, cb: (status: unknown, res: { v2?: { addresses?: { x: string; y: string }[] } }) => void): void }
}
declare global { interface Window { naver?: { maps: Maps }; navermap_authFailure?: () => void; cosrMapReady?: () => void } }

const WAIT = 8000
/** 키나 등록 주소가 맞지 않으면 네이버가 스크립트를 불러온 뒤에 알려 주므로, 이미 그린 지도도 숨기게 한다 */
export const mapBlocked = ref(false)
let loading: Promise<Maps> | undefined
let asked = false
/** 지도 스크립트를 이 페이지에 넣은 적이 있는지 */
export const mapsAsked = () => asked

const within = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('시간 초과')), WAIT))])

/** 지도 스크립트는 오시는 길 화면에서 한 번만 불러온다. 실패하면 다음에 다시 시도한다 */
export function loadMaps(id: string): Promise<Maps> {
  // http 화면(로컬 개발)에서는 네이버가 http 주소로 요청해 CSP에 막히므로 불러오지 않는다
  if (location.protocol !== 'https:') return Promise.reject(new Error('https 아님'))
  loading ??= within(new Promise<Maps>((ok, no) => {
    window.navermap_authFailure = () => { mapBlocked.value = true; no(new Error('인증 실패')) }
    window.cosrMapReady = () => ok(window.naver!.maps)
    const s = document.createElement('script')
    s.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(id)}&submodules=geocoder&callback=cosrMapReady`
    s.onerror = () => { s.remove(); no(new Error('스크립트 오류')) }
    asked = true
    document.head.append(s)
  })).catch((e) => { loading = undefined; throw e })
  return loading
}

/** 주소를 좌표로 바꾼다. 찾지 못하면 오류 */
export const findAddress = (maps: Maps, query: string) => within(new Promise<LatLng>((ok, no) => {
  maps.Service.geocode({ query }, (status, res) => {
    const a = status === maps.Service.Status.OK ? res.v2?.addresses?.[0] : undefined
    if (a) ok(new maps.LatLng(Number(a.y), Number(a.x)))
    else no(new Error('주소 없음'))
  })
}))
