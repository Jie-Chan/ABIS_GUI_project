/**
 * 调用日志的枚举定义
 * 来源：《ABIS-GUI管理平台需求分析》1.4 日志与审计查询
 */
import logMessages from '../locales/zh-CN/logs.json' with { type: 'json' }

/** 五个业务接口 —— 需求 1.4 表格。健康检查不纳入调用日志。 */
export const LOG_APIS = [
  { key: 'comparison', method: 'POST', path: '/abis/{feature}/comparison' },
  { key: 'verification', method: 'POST', path: '/abis/{feature}/verification' },
  { key: 'identification', method: 'POST', path: '/abis/{feature}/identification' },
  { key: 'enrollment', method: 'PUT', path: '/abis/{feature}' },
  { key: 'delete', method: 'DELETE', path: '/abis/{feature}/{userId}/{delType}/{uuid}' },
].map(api => ({ ...api, label: logMessages.apiTypes[api.key] }))

export function normalizeLogApi(api) {
  return api === 'register' ? 'enrollment' : api
}

/** 生物模态 */
export const LOG_FEATURES = ['face', 'finger'].map(key => ({ key, label: logMessages.modalities[key] }))

export function normalizeLogFeature(feature) {
  return feature === 'fingerprint' ? 'finger' : feature
}

/** 结果状态 */
export const LOG_RESULTS = ['success', 'failure', 'running', 'waiting', 'unknown']
  .map(key => ({ key, label: logMessages.results[key] }))

/** Mock 导出和请求摘要使用的中文标签。 */
export const LOG_API_LABEL = Object.fromEntries(LOG_APIS.map(({ key, label }) => [key, label]))
export const LOG_FEATURE_LABEL = Object.fromEntries(LOG_FEATURES.map((f) => [f.key, f.label]))
export const LOG_RESULT_LABEL = Object.fromEntries(LOG_RESULTS.map((r) => [r.key, r.label]))
export const LOG_RESULT_TAG_TYPE = { success: 'success', failure: 'danger', running: 'primary', waiting: 'info', unknown: 'warning' }

export const SYNC_STAGES = ['ABIS_HANDLING']
export const ASYNC_STAGES = ['ADAPTER_RECEIVED', 'ADAPTER_CALLING', 'ADAPTER_RESPONDED']
export const STAGE_LABEL = logMessages.stages
export const STAGE_STATUS_TYPE = { WAITING: 'info', RUNNING: 'primary', SUCCESS: 'success', FAILED: 'danger', UNKNOWN: 'warning' }
export const PUBLICATION_LABEL = logMessages.publications
export const PUBLICATION_TYPE = { published: 'success', pending: 'warning', none: 'info', sync: 'info' }
