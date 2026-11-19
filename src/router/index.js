/**
 * 路由与角色守卫
 *
 * ⚠ 守卫仅用于前端体验（隐藏无权限入口），**不构成安全边界**。
 *   需求附录 A.2 要求权限在 ABIS 侧强制校验。
 */
import { createRouter, createWebHistory } from 'vue-router'
import { HOME_ROUTE, NAV_ITEMS } from '@/constants/nav'
import { useMock } from '@/api/config'
import { useAuthStore } from '@/stores/auth'
import { PERMISSION } from '@/constants/roles'

const routes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
    meta: { public: true, title: '登录' },
  },
  {
    path: '/',
    component: () => import('@/layouts/AdminLayout.vue'),
    redirect: `/${HOME_ROUTE}`,
    children: [...NAV_ITEMS.map(({ name, label, permission, component }) => ({
      path: name,
      name,
      component,
      meta: { title: label, permission },
    })), ...(useMock ? [{
      path: 'acceptance/recapture', name: 'recapture-acceptance',
      component: () => import('@/views/RecaptureAcceptanceView.vue'),
      meta: { title: '重采验收', permission: PERMISSION.APPLICANT_VIEW },
    }] : [])],
  },
  { path: '/:pathMatch(.*)*', redirect: `/${HOME_ROUTE}` },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()

  if (to.meta.public) {
    return true
  }

  await auth.restoreSession()
  if (!auth.isLoggedIn) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }

  if (to.meta.permission && !auth.hasPermission(to.meta.permission)) {
    return { name: HOME_ROUTE }
  }

  return true
})

export default router
