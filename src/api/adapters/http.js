import axios from 'axios'
import { SESSION_EXPIRED_EVENT, TOKEN_KEY } from '../config'
import { LocalizedError, managementError } from '../errors'
import { readHealth, readHostResources } from '../monitoring'
import { applicantDetailRecord, applicantListRecord, loadBiometricConfig, readThumbnail } from './applicantImages'
import { normalizeLogApi, normalizeLogFeature } from '@/constants/log'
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

function expireSession(config, body) {
  if (config?.url === '/auth/change-password' && body?.errorKey === 'INVALID_CREDENTIALS') return
  const authorization = config?.headers?.get('Authorization')
  if (authorization && authorization === `Bearer ${localStorage.getItem(TOKEN_KEY)}`) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }
}

function businessError(response, body, fallback) {
  const status = body?.code === 401 ? 401 : response.status
  if (status === 401) expireSession(response.config, body)
  return managementError(body, { url: response.config.url, status, fallback })
}

http.interceptors.response.use(response => response, async error => {
  if (axios.isCancel(error)) throw error
  const response = error.response
  const body = await errorBody(response?.data)
  if (response?.status === 401) expireSession(error.config, body)
  const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT'
  const fallback = response ? 'errors.http' : timedOut ? 'errors.timeout' : 'errors.network'
  throw managementError(body, { url: error.config?.url, status: response?.status, fallback })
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

async function requestData(config) {
  const response = await http.request(config)
  const body = response.data
  if (!body || typeof body !== 'object' || !Number.isInteger(body.code)) {
    throw new LocalizedError('errors.response.businessCode')
  }
  if (body.code !== 0) throw businessError(response, body)
  return body.data
}

async function json(config) {
  const data = await requestData(config)
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new LocalizedError('errors.response.businessData')
  }
  return data
}

const get = (url, params, signal) => json({ method: 'get', url, params, signal })
const send = (method, url, data) => json({ method, url, data })
const getUserImage = params => get('/images/current', query(params, ['userId', 'feature', 'fingerPosition']))

async function confirmOperation(method, url, data) {
  const result = await send(method, url, data)
  if (result.success !== true) throw managementError(result, { url, fallback: 'errors.response.operationUnconfirmed' })
}

function page(data) {
  if (!Array.isArray(data.items) || !Number.isSafeInteger(data.total) || data.total < 0) {
    throw new LocalizedError('errors.response.list')
  }
  return data
}

function accountIdentity(account) {
  if (account?.id == null || !account.username || !Object.values(ROLE).includes(account.role)) {
    throw new LocalizedError('errors.response.account')
  }
  return account
}

const accountPath = id => `/accounts/${encodeURIComponent(id)}`

function logRecord(record) {
  if (typeof record?.requestId !== 'string' || !record.requestId) throw new LocalizedError('errors.response.logMissingId')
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
    api: normalizeLogApi(record.api),
    feature: normalizeLogFeature(record.modality ?? record.feature),
    ...(!Object.hasOwn(record, 'responseSentAt') && Object.hasOwn(record, 'responsedAt')
      ? { responseSentAt: record.responsedAt } : {}),
    mode: 'sync',
    publication: 'sync',
    confirmedDurationMs: record.confirmedDurationMs ?? record.costMs ?? null,
    stages,
  }
}

async function logComparisonImages(record) {
  const feature = normalizeLogFeature(record.modality ?? record.feature)
  if (!['face', 'finger'].includes(feature)) throw new LocalizedError('errors.response.comparisonModality')

  const { requestBody, responseBody } = record
  const complete = record.result === 'success' && responseBody?.code === 200
  const results = complete ? responseBody.results : []
  if (!Array.isArray(results) || results.some(group => !Array.isArray(group?.target))) {
    throw new LocalizedError('errors.response.comparisonCandidates')
  }

  const params = Array.isArray(requestBody?.params) ? requestBody.params.filter(Boolean) : []
  const { fingerPositions } = feature === 'finger' ? await loadBiometricConfig() : {}
  const position = image => feature === 'finger' ? image?.fingerPosition ?? fingerPositions?.[image?.bioType] ?? null : null
  const group = (probe, targets = []) => ({
    probe: {
      userId: probe?.userId ?? record.userId ?? null,
      fingerPosition: position(probe) ?? record.fingerPosition ?? null,
      ...readThumbnail(probe ?? {}, feature),
    },
    candidates: targets.map((target, index) => ({
      userId: target?.userId ?? null,
      rank: index + 1,
      score: target?.score ?? null,
      fingerPosition: position(target),
      ...readThumbnail({ url: target?.url }, feature),
    })),
  })

  const groups = results.length
    ? results.map(({ bioId, target }) => group(params.find(param => bioId != null && param.bioId === bioId), target))
    : params.map(probe => group(probe))
  return { feature, complete, groups }
}

async function download(url, params) {
  const response = await http.get(url, { params, responseType: 'blob' })
  const { data } = response
  if (!(data instanceof Blob) || !data.size) throw new LocalizedError('errors.response.exportFile')
  if (/json/i.test(data.type)) {
    const body = await errorBody(data)
    if (body?.code !== 0) throw businessError(response, body, 'errors.response.exportJson')
    throw new LocalizedError('errors.response.exportJson')
  }
  if (/html/i.test(data.type)) throw new LocalizedError('errors.response.exportHtml')
  return data
}

async function unavailable() {
  throw new LocalizedError('errors.unavailable')
}

export default {
  async login(username, password) {
    const { token, account } = await send('post', '/auth/login', { username, password })
    if (typeof token !== 'string' || !token.trim()) throw new LocalizedError('errors.response.token')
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
    const { temporaryPassword, ...account } = await send('post', '/accounts', pick(payload, ['username', 'displayName', 'role', ...OPTIONAL_ACCOUNT_FIELDS]))
    return { ...accountIdentity(account), initialPassword: temporaryPassword }
  },
  updateAccount: (id, payload) => send('patch', accountPath(id), pick(payload, ACCOUNT_CHANGES)),
  async deleteAccount(id) {
    const deleted = await requestData({ method: 'delete', url: accountPath(id) })
    if (deleted !== true) throw new LocalizedError('errors.response.accountDeletion')
  },
  resetPassword: id => send('post', `${accountPath(id)}/reset-password`),

  async listApplicants(params) {
    const result = page(await get('/applicants', query(params, [...PAGE, ...TIME_AND_SORT, 'userId'])))
    return { ...result, items: await Promise.all(result.items.map(applicantListRecord)) }
  },
  async getApplicant(userId) {
    const detail = await get(`/applicants/${encodeURIComponent(userId)}`)
    if (detail.userId !== userId) throw new LocalizedError('errors.response.applicantId')
    const changes = detail.changes ?? []
    if (!Array.isArray(changes)) throw new LocalizedError('errors.response.applicantChanges')
    if (changes.some(change => change?.userId !== userId)) throw new LocalizedError('errors.response.changeApplicantId')
    return applicantDetailRecord({ ...detail, changes })
  },
  getUserImage,

  async listLogs(params) {
    const { items, total, serverTime } = page(await get('/logs', query(params, [...PAGE, ...LOG_FILTERS])))
    return { items: items.map(logRecord), total, serverTime }
  },
  async getLog(requestId, { signal } = {}) {
    const record = logRecord(await get(`/logs/${encodeURIComponent(requestId)}`, undefined, signal))
    if (record.requestId !== requestId) throw new LocalizedError('errors.response.logId')
    return record
  },
  async getLogComparisonImages(requestId, { signal } = {}) {
    const record = await get(`/logs/${encodeURIComponent(requestId)}/comparison-images`, undefined, signal)
    if (record.requestId !== requestId) throw new LocalizedError('errors.response.comparisonId')
    return logComparisonImages(record)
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
