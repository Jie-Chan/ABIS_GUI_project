import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import './styles/theme.css'

import App from './App.vue'
import router from './router'
import { SESSION_EXPIRED_EVENT, useMock } from './api/config'
import { useAuthStore } from './stores/auth'
import { consoleDisplayConfig, loadConsoleDisplayConfig } from './utils/consoleDisplay'
import { initializeLocale } from './locales'
import { elementLocale } from './locales/elementPlus'

const app = createApp(App)

app.use(createPinia())
if (!useMock) {
  const auth = useAuthStore()
  window.addEventListener(SESSION_EXPIRED_EVENT, () => {
    const route = router.currentRoute.value
    auth.clearSession()
    if (route.name && !route.meta.public) {
      router.replace({ name: 'login', query: { redirect: route.fullPath } })
    }
  })
}
loadConsoleDisplayConfig().then(() => {
  initializeLocale(consoleDisplayConfig.locale)
  app.use(router)
  app.use(ElementPlus, { get locale() { return elementLocale.value } })
  app.mount('#app')
})
