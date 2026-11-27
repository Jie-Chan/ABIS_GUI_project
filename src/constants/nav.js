/**
 * 导航项与权限矩阵的唯一来源。
 *
 * 侧栏可见性（AdminLayout）与路由守卫（router）共用本表。
 * 需求 1.1 的权限矩阵在代码里只此一处 —— 两边一旦各写一份并漂移，
 * 就会出现「显示出点了会被弹回的入口」或「藏起一个本来能进的页面」这类自相矛盾。
 *
 * ⚠ 前端角色控制**不构成安全边界**：需求附录 A.2 要求权限在 ABIS 侧强制校验，
 *   本表与守卫只用于隐藏无权限入口，属于体验优化。
 */
import { PERMISSION } from '@/constants/roles'
import { useMock } from '@/api/config'
import { t } from '@/locales'
import { monitorText } from '@/locales/monitor'

const showMonitoring = useMock || import.meta.env.MODE === 'integration'

export const HOME_ROUTE = useMock ? 'monitor' : 'applicants'

/**
 * 页面导航。`component` 保持函数形式，路由侧拿到的是懒加载。
 * 顺序即侧栏顺序，也是路由 children 的顺序。
 */
export const NAV_ITEMS = [
  { name: 'monitor', get label() { return monitorText('nav.services') }, permission: PERMISSION.MONITOR_VIEW, component: () => import('@/views/MonitorView.vue') },
  { name: 'host-resources', get label() { return monitorText('nav.hosts') }, permission: PERMISSION.MONITOR_VIEW, component: () => import('@/views/HostResourcesView.vue') },
  { name: 'applicants', get label() { return t('common.pageTitle.routes.applicants') }, permission: PERMISSION.APPLICANT_VIEW, component: () => import('@/views/ApplicantView.vue') },
  {
    name: 'threshold',
    get label() { return t('common.pageTitle.routes.threshold') },
    permission: PERMISSION.THRESHOLD_EDIT,
    component: () => import('@/views/ThresholdView.vue'),
  },
  { name: 'accounts',  get label() { return t('common.pageTitle.routes.accounts') },     permission: PERMISSION.ACCOUNT_VIEW, component: () => import('@/views/AccountView.vue') },
  { name: 'logs',      get label() { return t('common.pageTitle.routes.logs') },     permission: PERMISSION.LOG_VIEW,       component: () => import('@/views/LogView.vue') },
  { name: 'audits',    get label() { return t('common.pageTitle.routes.audits') },     permission: PERMISSION.AUDIT_VIEW,     component: () => import('@/views/AuditView.vue') },
].filter(item => showMonitoring || item.permission !== PERMISSION.MONITOR_VIEW)
