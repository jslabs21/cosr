import { Capacitor } from '@capacitor/core'

export const isApp = Capacitor.isNativePlatform()
const BASE = import.meta.env.VITE_API_BASE ?? ''
const TOKEN = 'cosr_token'

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

/** 앱은 쿠키를 쓸 수 없어 토큰을 저장하고, 웹은 HttpOnly 쿠키라 저장하지 않는다 */
export function saveToken(token?: string) {
  if (!isApp) return
  if (token) localStorage.setItem(TOKEN, token)
  else localStorage.removeItem(TOKEN)
}

let onExpired = () => {}
export const setOnExpired = (fn: () => void) => { onExpired = fn }

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'x-client': isApp ? 'app' : 'web' }
  const token = isApp && localStorage.getItem(TOKEN)
  if (token) headers.authorization = `Bearer ${token}`
  const file = body instanceof Blob
  if (body !== undefined) headers['content-type'] = file ? body.type : 'application/json'
  let res: Response
  try {
    res = await fetch(`${BASE}/api${path}`, { method, headers, body: file ? body : body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new HttpError(0, '서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && path !== '/login') onExpired()
    throw new HttpError(res.status, data.message ?? '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.')
  }
  return data as T
}

export const api = {
  get: <T = any>(path: string, query?: Record<string, unknown>) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
    return request<T>('GET', q.size ? `${path}?${q}` : path)
  },
  post: <T = any>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T = any>(path: string, body: unknown = {}) => request<T>('PUT', path, body),
  del: <T = any>(path: string, body: unknown = {}) => request<T>('DELETE', path, body),
}

export const fileUrl = (path: string) => `${BASE}/files/${path}`

/** 올리기 전에 긴 변 1600px, WebP로 줄인다 */
export async function uploadImage(kind: 'space' | 'popup', file: File): Promise<string> {
  const bmp = await createImageBitmap(file).catch(() => { throw new HttpError(400, '열 수 없는 사진입니다. JPG나 PNG 파일을 선택해 주세요.') })
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
  const cv = document.createElement('canvas')
  cv.width = Math.round(bmp.width * k)
  cv.height = Math.round(bmp.height * k)
  cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height)
  const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/webp', 0.82))
  if (!blob) throw new HttpError(400, '사진을 변환하지 못했습니다.')
  return (await api.post<{ path: string }>(`/admin/files/${kind}`, blob)).path
}
