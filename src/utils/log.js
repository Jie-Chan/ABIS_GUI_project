import { LOG_API_LABEL, LOG_FEATURE_LABEL, normalizeLogApi, normalizeLogFeature } from '@/constants/log'
import logMessages from '@/locales/zh-CN/logs.json' with { type: 'json' }

/** 日志时间采用带时区的 ISO 时间；缺失、无效或倒序均不猜测耗时。 */
export function durationMs(start, end) {
  if (!start || !end) return null
  const value = Date.parse(end) - Date.parse(start)
  return Number.isFinite(value) && value >= 0 ? value : null
}

export function formatDuration(value) {
  if (value == null || !Number.isFinite(value) || value < 0) return '—'
  if (value < 1000) return `${Math.floor(value)} ms`
  if (value < 60000) return `${Number((value / 1000).toFixed(2))} s`
  const seconds = Math.floor(value / 1000)
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ${seconds % 60} s`
  return `${Math.floor(seconds / 3600)} h ${Math.floor(seconds % 3600 / 60)} min ${seconds % 60} s`
}

/** 业务执行结束不等于异步响应已交付；已确认闭环但时间缺失时固定显示占位。 */
export function isRequestComplete(record) {
  return record.mode === 'sync' ? ['success', 'failure'].includes(record.result) : record.publication === 'published'
}

export function requestDuration(record, now = Date.now()) {
  const final = record.mode === 'sync' ? record.responseSentAt : record.publishedAt
  const complete = isRequestComplete(record)
  const confirmed = Number.isFinite(record.confirmedDurationMs) && record.confirmedDurationMs >= 0 ? record.confirmedDurationMs : null
  const elapsed = Number.isFinite(now) && record.receivedAt ? now - Date.parse(record.receivedAt) : null
  const value = complete ? confirmed ?? durationMs(record.receivedAt, final) : Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null
  const label = complete ? logMessages.duration.exportTotal : logMessages.duration.elapsed
  return { value, label, text: formatDuration(value) }
}

export function sortEvents(events = []) {
  return [...events].sort((a, b) => {
    const first = Date.parse(a.at), second = Date.parse(b.at)
    return Number.isFinite(first) && Number.isFinite(second) ? first - second : 0
  })
}

export function handlingStages(record) {
  return (record.stages || []).flatMap(stage => stage.key === 'ABIS_HANDLING'
    ? [stage] : (stage.children || []).filter(child => child.key === 'ABIS_HANDLING'))
}

/** 优先使用相应入口的接收 Event，列表摘要可以直接提供入口字段。 */
export function requestEntry(record) {
  const events = record.mode === 'sync'
    ? handlingStages(record).flatMap(stage => stage.events || [])
    : record.stages?.find(stage => stage.key === 'ADAPTER_RECEIVED')?.events || []
  const entry = sortEvents(events).find(event => event.kind === 'RECEIVED')
  const payload = entry?.payload
  return {
    userId: payload && Object.hasOwn(payload, 'userId') ? payload.userId ?? null : record.userId ?? null,
    api: normalizeLogApi(payload?.api || record.api || ''),
    feature: normalizeLogFeature(payload?.feature || record.feature),
    fingerPosition: payload?.fingerPosition ?? record.fingerPosition ?? null,
    receivedAt: entry?.at || record.receivedAt || null,
  }
}

export function currentRequestStage(record) {
  if (record.mode === 'sync') return 'ABIS_HANDLING'
  const stages = record.stages || []
  const received = stages.find(stage => stage.key === 'ADAPTER_RECEIVED')
  const calling = stages.find(stage => stage.key === 'ADAPTER_CALLING')
  if (record.publication === 'pending') return 'ADAPTER_RESPONDED'
  if (calling && (calling.retryPending || ['RUNNING', 'UNKNOWN'].includes(calling.status))) return 'ADAPTER_CALLING'
  if (record.result === 'failure' && handlingStages(record).some(stage => stage.status === 'FAILED' && stage.applicable !== false)) return 'ABIS_HANDLING'
  if (received?.status === 'FAILED') return 'ADAPTER_RECEIVED'
  if (record.publication === 'published') return 'ADAPTER_RESPONDED'
  const latest = [...stages].reverse().find(stage => stage.applicable !== false && (stage.startedAt || stage.status !== 'WAITING'))?.key
  return latest === 'ADAPTER_RECEIVED' && received?.status === 'SUCCESS' ? 'ADAPTER_CALLING' : latest || 'ADAPTER_RECEIVED'
}

/** 列表、详情、筛选和导出共用的请求摘要。 */
export function projectRequest(record) {
  const entry = requestEntry(record)
  const sent = handlingStages(record).flatMap(stage => stage.events || []).filter(event => event.kind === 'RESPONDED' && event.status === 'SUCCESS')
  const responseSentAt = Object.hasOwn(record, 'responseSentAt') ? record.responseSentAt : sortEvents(sent).at(-1)?.at || null
  const operation = LOG_API_LABEL[entry.api] || entry.api
  const result = { ...record, ...entry, responseSentAt, apiLabel: operation || '—' }
  const separator = ['comparison', 'verification', 'identification'].includes(entry.api) ? ' ' : ''
  result.operationLabel = `${LOG_FEATURE_LABEL[result.feature] || ''}${separator}${operation}`
  result.currentStage = currentRequestStage(result)
  result.calledAt = formatLogTime(entry.receivedAt).split('.')[0]
  result.costMs = isRequestComplete(result) ? requestDuration(result).value : null
  return result
}

export function identificationCandidateCount(response) {
  if (Array.isArray(response?.candidates)) return response.candidates.length
  if (response?.code !== 200 || !Array.isArray(response.results)
    || !response.results.every(group => Array.isArray(group?.target))) return null
  return response.results.reduce((count, group) => count + group.target.length, 0)
}

export function processingSpans(stage) {
  const events = sortEvents(stage.events)
  const executions = [...new Set(events.filter(event => event.kind.startsWith('PROCESSING_')).map(event => event.executionId))]
  return executions.map(executionId => ({
    executionId,
    start: events.find(event => event.kind === 'PROCESSING_STARTED' && event.executionId === executionId),
    end: events.find(event => event.kind === 'PROCESSING_ENDED' && event.executionId === executionId),
  }))
}

export function handlingSpan(stage) {
  const events = sortEvents(stage.events)
  return {
    startedAt: events.find(event => event.kind === 'RECEIVED')?.at || null,
    endedAt: events.filter(event => event.kind === 'RESPONDED' && event.status === 'SUCCESS').at(-1)?.at || null,
  }
}

/** 将 ABIS 实际处理插入同一调用时间线；采集时间不参与排序。 */
export function stageTimeline(stage) {
  const entries = (stage.events || []).map(event => ({
    key: event.id, type: 'event', at: event.at, event,
  }))
  const withoutStart = []
  for (const child of stage.children || []) {
    const at = handlingSpan(child).startedAt
    const entry = { key: child.instanceId, type: 'handling', at, stage: child }
    if (at && Number.isFinite(Date.parse(at))) entries.push(entry)
    else withoutStart.push(entry)
  }
  entries.sort((a, b) => {
    const first = Date.parse(a.at), second = Date.parse(b.at)
    if (!Number.isFinite(first)) return Number.isFinite(second) ? 1 : 0
    if (!Number.isFinite(second)) return -1
    return first - second
  })
  // 没有开始证据时只关联尝试，不拿调用时间冒充 ABIS 开始时间。
  for (const entry of withoutStart) {
    const index = entries.findIndex(item => item.type === 'event'
      && item.event.kind === 'CALL_STARTED' && item.event.attemptId === entry.stage.attemptId)
    if (index >= 0) entries.splice(index + 1, 0, entry)
    else entries.push(entry)
  }
  return entries
}

export function formatEventTime(value) {
  const text = formatLogTime(value)
  return text === '—' ? text : text.split(' ')[1]
}

/** 同一天只写一次日期；跨天或缺失时间时保留各自的完整信息。 */
export function formatStageTimeRange(start, end) {
  const first = formatLogTime(start), last = formatLogTime(end)
  const sameDay = first !== '—' && last !== '—' && first.split(' ')[0] === last.split(' ')[0]
  return `${first} → ${sameDay ? formatEventTime(end) : last}`
}

/** 定位当前请求、当前尝试和所选发送记录，绝不回退到另一条响应。 */
export function responseForEvent(record, selected) {
  if (selected?.requestId !== record.requestId) return null
  return handlingStages(record).flatMap(stage => stage.events || []).find(event =>
    event.kind === 'RESPONDED' && event.requestId === record.requestId && event.id === selected.id && event.attemptId === selected.attemptId
  )?.responseBody ?? null
}

export function formatLogTime(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—'
  const date = new Date(value)
  const pad = (n, size = 2) => String(n).padStart(size, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

/** 仅展示对应尝试实际记录的 ABIS 入参，不用 MQ 入口元数据代替正文。 */
export function requestForAttempt(record, attemptId) {
  const events = record.mode === 'sync' ? handlingStages(record).flatMap(s => s.events || []) : record.stages?.find(s => s.key === 'ADAPTER_CALLING')?.events || []
  return events.find(e => e.requestId === record.requestId && e.attemptId === attemptId && e.kind === (record.mode === 'sync' ? 'RECEIVED' : 'CALL_STARTED'))?.requestBody ?? null
}
