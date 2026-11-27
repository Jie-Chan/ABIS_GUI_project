import { LOG_APIS, normalizeLogApi, normalizeLogFeature } from '../constants/log.js'

const LOG_LINE = /^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?\]\[abis_log\]\[(INFO|DEBUG)\]\[app\]\s+(.+)$/
const HTTP_MESSAGE = /^(HTTP_REQUEST|HTTP_RESPONSE):\s*requestId=([^,\s]+),\s*method=([A-Z]+),\s*path=([^,\s]+)(?:,\s*(.*))?$/
const DEBUG_MESSAGE = /^requestId=([^,\s]+),\s*(.+)$/
const LOCAL_TIMESTAMP = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?$/
const BUSINESS_MESSAGES = {
  enrollment: { operation: 'add', success: /(?:^|,\s*)operation=enroll,\s*enrollment successful$/ },
  delete: { operation: 'delete', success: /(?:^|,\s*)operation=delete,\s*deletion successful$/ },
  identification: { operation: 'identification', success: /^message:\s*Processing successful$/ },
}

function wallClockMicros(dateTime, fraction = '') {
  return Date.parse(`${dateTime}Z`) * 1000 + Number(fraction.padEnd(6, '0'))
}

function requestWindow(record) {
  // Loki 应用日志没有时区，只与同样没有时区的接口时间对比。
  function read(value) {
    const match = LOCAL_TIMESTAMP.exec(value ?? '')
    return match ? wallClockMicros(`${match[1]}T${match[2]}`, match[3]) : NaN
  }
  const start = read(record.receivedAt)
  const end = read(record.responseSentAt ?? record.responsedAt)
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && end >= start ? { start, end } : null
}

function readLogLine(line, requestId) {
  if (typeof line !== 'string') return null
  const match = LOG_LINE.exec(line)
  if (!match) return null
  const [, clock, fraction = '', level, message] = match
  const dateTime = clock.replace(' ', 'T')
  const at = wallClockMicros(dateTime, fraction)
  if (!Number.isSafeInteger(at)) return null
  const timestamp = fraction ? `${dateTime}.${fraction}` : dateTime

  if (level === 'DEBUG') {
    const debug = DEBUG_MESSAGE.exec(message)
    return debug?.[1] === requestId ? { at, timestamp, message: debug[2] } : null
  }

  const http = HTTP_MESSAGE.exec(message)
  if (http?.[2] !== requestId) return null
  const [, kind, , method, path, details = ''] = http
  const status = /(?:^|,\s*)status=([1-5]\d{2})(?:,|$)/.exec(details)
  return { at, timestamp, kind, method, path, status: status ? Number(status[1]) : null }
}

function matchesRoute(path, route, feature) {
  const segments = path.split('/')
  return segments.length === route.length && route.every((part, index) => {
    if (part === '{feature}') return normalizeLogFeature(segments[index]) === feature
    if (part.startsWith('{')) return Boolean(segments[index])
    return segments[index] === part
  })
}

function readHttpCall(events) {
  const requests = events.filter(line => line.kind === 'HTTP_REQUEST')
  const responses = events.filter(line => line.kind === 'HTTP_RESPONSE')
  const request = requests[0]
  const response = responses[0]
  const ambiguous = requests.length > 1 || responses.length > 1
    || Boolean(request && response && (request.path !== response.path || request.at > response.at))
  return ambiguous ? null : { request, response }
}

function readWindowedCall(events, insideWindow) {
  const call = readHttpCall(events.filter(insideWindow))
  if (!call?.request || !call.response) return null

  // 不能把跨出本次时间范围的同路径调用和区间内的记录拼成一对。
  const path = call.request.path
  const previous = events.findLast(event => event.path === path && event.at < call.request.at)
  const next = events.find(event => event.path === path && event.at > call.response.at)
  if (previous?.kind === 'HTTP_REQUEST' || next?.kind === 'HTTP_RESPONSE') return null
  return call
}

function elapsedMs(start, end) {
  return start && end && end.at >= start.at ? (end.at - start.at) / 1000 : null
}

function readBusinessStep(lines, call, api, feature) {
  const markers = BUSINESS_MESSAGES[api]
  if (!markers) return {}
  if (!call) return null
  // 查重的结果日志是通用消息，先按查重接口自己的 HTTP 区间收窄。
  const events = lines.filter(line => line.message
    && (!call.request || line.at >= call.request.at) && (!call.response || line.at <= call.response.at))
  const starts = events.filter(({ message }) => {
    const match = /^received ([a-z]+) (.+) request$/.exec(message)
    return match && normalizeLogFeature(match[1]) === feature && match[2] === markers.operation
  })
  const finishes = events.filter(({ message }) => {
    const modality = /(?:^|,\s*)modality=([^,\s]+)/.exec(message)?.[1]
    return (!modality || normalizeLogFeature(modality) === feature) && markers.success.test(message)
  })
  if (starts.length > 1 || finishes.length > 1) return null
  const start = starts[0]
  const end = api === 'identification' && !start ? undefined : finishes[0]
  return start && end && start.at > end.at ? null : { start, end }
}

export function readRequestLogLoki(record) {
  const result = {
    httpStatus: null,
    businessStartedAt: null,
    businessEndedAt: null,
    businessDurationMs: null,
    businessSucceeded: false,
    featureExtractionStartedAt: null,
    featureExtractionEndedAt: null,
    featureExtractionDurationMs: null,
  }
  const api = LOG_APIS.find(entry => entry.key === normalizeLogApi(record.api))
  const feature = normalizeLogFeature(record.feature ?? record.modality)
  if (!api || !feature || !record.requestId || !Array.isArray(record.lokiLogs)) return result

  const lines = [...new Set(record.lokiLogs)]
    .map(line => readLogLine(line, record.requestId))
    .filter(Boolean)
    .sort((left, right) => left.at - right.at)
  const route = api.path.split('/')
  const requests = lines.filter(line => line.method === api.method && matchesRoute(line.path, route, feature))
  const extractions = api.key === 'identification'
    ? lines.filter(line => line.method === 'POST' && matchesRoute(line.path, ['', 'abis', '{feature}', 'features'], feature))
    : []
  let call = readHttpCall(requests)
  let business = readBusinessStep(lines, call, api.key, feature)
  let extraction = readHttpCall(extractions)

  const window = requestWindow(record)
  if (window && (!call || !business || !extraction)) {
    const inside = line => line.at >= window.start && line.at <= window.end
    if (!call) {
      call = readWindowedCall(requests, inside)
      business = readBusinessStep(lines.filter(inside), call, api.key, feature)
      extraction = extraction && extractions.every(inside) ? extraction : readWindowedCall(extractions, inside)
    } else {
      if (!business) business = readBusinessStep(lines.filter(inside), call, api.key, feature)
      if (!extraction) extraction = readWindowedCall(extractions, inside)
    }
  }

  return {
    httpStatus: call?.response?.status ?? null,
    businessStartedAt: business?.start?.timestamp ?? null,
    businessEndedAt: business?.end?.timestamp ?? null,
    businessDurationMs: elapsedMs(business?.start, business?.end),
    businessSucceeded: Boolean(business?.end),
    featureExtractionStartedAt: extraction?.request?.timestamp ?? null,
    featureExtractionEndedAt: extraction?.response?.timestamp ?? null,
    featureExtractionDurationMs: elapsedMs(extraction?.request, extraction?.response),
  }
}
