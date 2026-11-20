import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import './styles/theme.css'

import App from './App.vue'
import router from './router'
import { SESSION_EXPIRED_EVENT, useMock } from './api/config'
import { useAuthStore } from './stores/auth'
import { loadConsoleDisplayConfig } from './utils/consoleDisplay'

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
app.use(router)
app.use(ElementPlus, { locale: zhCn })

loadConsoleDisplayConfig().then(() => app.mount('#app'))
