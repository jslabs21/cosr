import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { listenBackButton } from './lib/back'
import { setOnExpired } from './lib/api'
import { useAuth } from './lib/auth'
import { router } from './router'
import './style.css'

const app = createApp(App).use(createPinia())
setOnExpired(() => {
  const auth = useAuth()
  if (!auth.user) return
  auth.clear()
  void router.push({ path: '/login', query: { next: router.currentRoute.value.fullPath } })
})
listenBackButton()
app.use(router).mount('#app')
