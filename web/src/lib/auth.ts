import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api, isApp, saveToken } from './api'
import { startPush, stopPush } from './push'

export interface User { user_id: number; email: string; name: string; phone: string; role: 'ADMIN' | 'STAFF' | 'CUSTOMER'; must_change_pw: 'Y' | 'N' }

export const useAuth = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const loaded = ref(false)
  const unread = ref(0)
  const isStaff = computed(() => user.value?.role === 'STAFF' || user.value?.role === 'ADMIN')
  const isAdmin = computed(() => user.value?.role === 'ADMIN')

  async function load() {
    user.value = (await api.get<{ user: User | null }>('/me')).user
    loaded.value = true
    if (user.value?.must_change_pw === 'N') { void refreshUnread(); void startPush() }
  }
  async function enter(path: '/login' | '/signup', body: object) {
    saveToken((await api.post<{ token?: string }>(path, body)).token)
    await load()
  }
  async function logout() {
    await stopPush()
    // 웹은 서버가 쿠키를 지워야 로그아웃되므로 실패하면 로그인 상태를 유지하고 오류를 알린다.
    // 앱은 저장된 토큰을 지우면 되므로 통신이 안 돼도 로그아웃한다.
    await api.post('/logout').catch((e) => { if (!isApp) throw e })
    clear()
  }
  function clear() { saveToken(); user.value = null; unread.value = 0 }
  async function refreshUnread() { unread.value = (await api.get<{ n: number }>('/my/notifications/unread').catch(() => ({ n: 0 }))).n }
  return { user, loaded, unread, isStaff, isAdmin, load, enter, logout, clear, refreshUnread }
})
