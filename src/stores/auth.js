/**
 * 登录态与当前账户角色
 * 需求 1.1：本地账户 + 密码认证；会话应有空闲超时。
 */
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import api from '@/api'
import { TOKEN_KEY } from '@/api/config'
import { LocalizedError } from '@/api/errors'
import { hasPermission as checkPermission } from '@/constants/roles'
import { useNavigationStore } from '@/stores/navigation'
import { useApplicantListStore } from '@/stores/applicants'

export const useAuthStore = defineStore('auth', () => {
  const account = ref(null)
  const token = ref(localStorage.getItem(TOKEN_KEY) || '')

  const isLoggedIn = computed(() => !!account.value)
  const role = computed(() => account.value?.role || '')

  /** 判断当前账户是否具备某权限（仅用于界面可见性，非安全边界） */
  function hasPermission(permission) {
    return checkPermission(role.value, permission)
  }

  async function login(username, password) {
    const result = await api.login(username, password)
    useNavigationStore().reset()
    useApplicantListStore().reset()
    account.value = result.account
    token.value = result.token
    localStorage.setItem(TOKEN_KEY, result.token)
    return result
  }

  async function logout() {
    try {
      await api.logout()
    } finally {
      clearSession()
    }
  }

  function clearSession() {
    useNavigationStore().reset()
    useApplicantListStore().reset()
    account.value = null
    token.value = ''
    localStorage.removeItem(TOKEN_KEY)
  }

  async function refreshAccount() {
    const currentToken = token.value
    const session = await api.getSession()
    if (token.value !== currentToken) return
    if (!session?.account) throw new LocalizedError('errors.keys.UNAUTHENTICATED')
    account.value = session.account
  }

  let restoring
  async function restoreSession() {
    if (isLoggedIn.value || !token.value) return
    if (!restoring) {
      const restoringToken = token.value
      restoring = refreshAccount().catch(() => {
        if (token.value === restoringToken) clearSession()
      }).finally(() => { restoring = null })
    }
    await restoring
  }

  return { account, token, isLoggedIn, role, login, logout, hasPermission, clearSession, refreshAccount, restoreSession }
})
