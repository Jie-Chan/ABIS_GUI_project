import axios from 'axios'
import { SESSION_EXPIRED_EVENT, TOKEN_KEY } from '../config'
import { readHealth, readHostResources } from '../monitoring'
import { applicantDetailRecord, applicantListRecord } from './applicantImages'
import { normalizeLogFeature } from '@/constants/log'
import { ROLE } from '@/constants/roles'
import { OPTIONAL_ACCOUNT_FIELDS } from '@/utils/account'

const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/abis-admin',
  timeout: 15000,
  paramsSerializer: { indexes: null },
})

http.interceptors.request.use(config => {
  const token = localStorage.getItem(TOKEN_KEY)
  if (token && config.url !== '/auth/login') config.headers.Authorization = `Bearer ${token}`
  return config
})

async function errorBody(data) {
  if (!(data instanceof Blob)) return data
  try { return JSON.parse(await data.text()) }
  catch { return null }
}

function apiError(body, fallback, status) {
  return Object.assign(new Error(body?.msg || body?.message || fallback), {
    code: body?.errorKey || body?.code,
    status,
  })
}

function expireSession(config) {
  const authorization = config?.headers?.get('Authorization')
  if (authorization && authorization === `Bearer ${localStorage.getItem(TOKEN_KEY)}`) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }
}

function businessError(response, body, fallback) {
  const status = body?.code === 401 ? 401 : response.status
  if (status === 401) expireSession(response.config)
  return apiError(body, fallback, status)
}

http.interceptors.response.use(response => response, async error => {
  if (axios.isCancel(error)) throw error
  const response = error.response
  const isLogin = error.config?.url === '/auth/login'
  if (response?.status === 401) expireSession(error.config)
  const body = await errorBody(response?.data)
  let message = '无法连接管理 API，请检查联调地址与网络'
  if (error.code === 'ECONNABORTED') message = '接口请求超时，请稍后重试'
  else if (response?.status === 401) message = isLogin ? '用户名或密码有误' : '登录状态已失效，请重新登录'
  else if (response) message = `接口请求失败（HTTP ${response.status}）`
  throw apiError(body, message, response?.status)
})

const PAGE = ['page', 'pageSize']
const TIME_AND_SORT = ['startTime', 'endTime', 'sortBy', 'sortOrder']
const LOG_FILTERS = [...TIME_AND_SORT, 'requestId', 'userId', 'requestIds', 'api', 'feature', 'result']
const AUDIT_FILTERS = [...TIME_AND_SORT, 'operator', 'action', 'result']
const ACCOUNT_CHANGES = ['displayName', 'role', 'enabled', ...OPTIONAL_ACCOUNT_FIELDS]

function pick(source, fields) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(source, key)).map(key => [key, source[key]]))
}

function query(source = {}, fields) {
  return Object.fromEntries(Object.entries(pick(source, fields)).filter(([, value]) => (
    value != null && value !== '' && (!Array.isArray(value) || value.length > 0)
  )))
}

async function json(config) {
  const response = await http.request(config)
  const body = response.data
  if (!body || typeof body !== 'object' || !Number.isInteger(body.code)) {
    throw new Error('管理 API 响应缺少有效的业务码 code')
  }
  if (body.code !== 0) throw businessError(response, body, '管理 API 操作失败')
  const { data } = body
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('管理 API 响应缺少有效的业务对象 data')
  }
  return data
}

const get = (url, params, signal) => json({ method: 'get', url, params, signal })
const send = (method, url, data) => json({ method, url, data })
const getUserImage = params => get('/images/current', query(params, ['userId', 'feature', 'fingerPosition']))

async function confirmOperation(method, url, data) {
  const result = await send(method, url, data)
  if (result.success !== true) throw apiError(result, '服务端未确认操作成功')
}

function page(data) {
  if (!Array.isArray(data.items) || !Number.isSafeInteger(data.total) || data.total < 0) {
    throw new Error('列表响应缺少有效的 items 或 total')
  }
  return data
}

function accountIdentity(account) {
  if (account?.id == null || !account.username || !Object.values(ROLE).includes(account.role)) {
    throw new Error('认证响应缺少有效的账户或角色')
  }
  return account
}

const accountPath = id => `/accounts/${encodeURIComponent(id)}`

function logRecord(record) {
  if (typeof record?.requestId !== 'string' || !record.requestId) throw new Error('日志记录缺少请求 ID')
  const stages = (record.stages ?? []).map(stage => {
    const attemptId = stage.attemptId ?? stage.events?.find(event => event.attemptId)?.attemptId ?? record.requestId
    return {
      ...stage,
      attemptId,
      events: (stage.events ?? []).map(event => ({ ...event, attemptId: event.attemptId ?? attemptId })),
    }
  })
  return {
    ...record,
    id: record.requestId,
    api: record.api === 'register' ? 'enrollment' : record.api,
    feature: normalizeLogFeature(record.modality ?? record.feature),
    ...(!Object.hasOwn(record, 'responseSentAt') && Object.hasOwn(record, 'responsedAt')
      ? { responseSentAt: record.responsedAt } : {}),
    mode: 'sync',
    publication: 'sync',
    confirmedDurationMs: record.confirmedDurationMs ?? record.costMs ?? null,
    stages,
  }
}

async function download(url, params) {
  const response = await http.get(url, { params, responseType: 'blob' })
  const { data } = response
  if (!(data instanceof Blob) || !data.size) throw new Error('导出接口未返回有效文件')
  if (/json/i.test(data.type)) {
    const body = await errorBody(data)
    const message = '导出接口返回了 JSON 响应'
    if (body?.code !== 0) throw businessError(response, body, message)
    throw new Error(message)
  }
  if (/html/i.test(data.type)) throw new Error('导出接口返回了网页，请检查管理 API 地址')
  return data
}

async function unavailable() {
  throw new Error('该功能不在本次 HTTP 联调范围内')
}

export default {
  async login(username, password) {
    const { token, account } = await send('post', '/auth/login', { username, password })
    if (typeof token !== 'string' || !token.trim()) throw new Error('登录响应缺少 Token')
    return { token, account: accountIdentity(account) }
  },
  logout: () => confirmOperation('post', '/auth/logout'),
  async getSession() {
    const { account } = await get('/auth/session')
    return { account: accountIdentity(account) }
  },
  changePassword: ({ oldPassword, newPassword }) => confirmOperation('post', '/auth/change-password', { oldPassword, newPassword }),

  async listAccounts(params) {
    return page(await get('/accounts', query(params, [...PAGE, 'keyword'])))
  },
  async createAccount(payload) {
    const { account, temporaryPassword } = await send('post', '/accounts', pick(payload, ['username', 'displayName', 'role', ...OPTIONAL_ACCOUNT_FIELDS]))
    return { ...accountIdentity(account), initialPassword: temporaryPassword }
  },
  updateAccount: (id, payload) => send('patch', accountPath(id), pick(payload, ACCOUNT_CHANGES)),
  deleteAccount: id => confirmOperation('delete', accountPath(id)),
  resetPassword: id => send('post', `${accountPath(id)}/reset-password`),

  async listApplicants(params) {
    const result = page(await get('/applicants', query(params, [...PAGE, ...TIME_AND_SORT, 'userId'])))
    return { ...result, items: await Promise.all(result.items.map(applicantListRecord)) }
  },
  async getApplicant(userId) {
    const detail = await get(`/applicants/${encodeURIComponent(userId)}`)
    if (detail.userId !== userId) throw new Error('申请人详情的 ID 与所选申请人不一致')
    delete detail.changes
    return applicantDetailRecord(detail)
  },
  async getApplicantChanges(userId, { signal } = {}) {
    const { changes } = await get(`/applicants/${encodeURIComponent(userId)}/changes`, undefined, signal)
    if (!Array.isArray(changes)) throw new Error('入库变更响应缺少有效的 changes')
    if (changes.some(change => change?.userId !== userId)) throw new Error('入库变更记录的申请人 ID 与所选申请人不一致')
    return changes
  },
  getUserImage,

  async listLogs(params) {
    const { items, total, serverTime } = page(await get('/logs', query(params, [...PAGE, ...LOG_FILTERS])))
    return { items: items.map(logRecord), total, serverTime }
  },
  async getLog(requestId, { signal } = {}) {
    const record = logRecord(await get(`/logs/${encodeURIComponent(requestId)}`, undefined, signal))
    if (record.requestId !== requestId) throw new Error('日志详情的请求 ID 与所选记录不一致')
    return record
  },
  exportLogs: params => download('/logs/export', query(params, LOG_FILTERS)),
  async listAudits(params) {
    return page(await get('/audits', query(params, [...PAGE, ...AUDIT_FILTERS])))
  },
  exportAudits: params => download('/audits/export', query(params, AUDIT_FILTERS)),

  getThresholds: () => get('/thresholds'),
  updateThresholds: ({ face, finger }) => send('patch', '/thresholds', { face, finger }),

  getHealth: options => readHealth(options, localStorage.getItem(TOKEN_KEY)),
  getHostResources: options => readHostResources(options, localStorage.getItem(TOKEN_KEY)),
  getRecaptureScenario: unavailable,
  setRecaptureScenario: unavailable,
}

export { http }
