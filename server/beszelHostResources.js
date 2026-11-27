import { readFileSync } from 'node:fs'
import { DEFAULT_HOST_RESOURCE_RANGE, HOST_RESOURCES_PATH, HOST_RESOURCE_GROUPS, HOST_RESOURCE_RANGES } from '../src/constants/hostResources.js'
import { MONITOR_HEALTH_PATH, MONITOR_REFRESH_INTERVAL_MS, MONITOR_SERVICE_IDS } from '../src/constants/monitor.js'
import { hasPermission, PERMISSION, ROLE_PERMISSIONS } from '../src/constants/roles.js'

const SAMPLE_FIELDS = [
  'created', 'stats.cpu', 'stats.cpub',
  'stats.mp', 'stats.mu', 'stats.m', 'stats.mem', 'stats.swap', 'stats.mb', 'stats.su', 'stats.s',
  'stats.du', 'stats.d', 'stats.dp', 'stats.dio', 'stats.dios', 'stats.b',
].join(',')

function localizedNames(displayName, fallback) {
  const zh = typeof displayName?.['zh-CN'] === 'string' ? displayName['zh-CN'].trim() : ''
  const en = typeof displayName?.['en-US'] === 'string' ? displayName['en-US'].trim() : ''
  const fr = typeof displayName?.['fr-FR'] === 'string' ? displayName['fr-FR'].trim() : ''
  const name = zh || fallback || en || fr
  return name ? { 'zh-CN': name, ...(en ? { 'en-US': en } : {}), ...(fr ? { 'fr-FR': fr } : {}) } : undefined
}

export function loadBeszelConfig(file) {
  let config
  try {
    config = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Error('无法读取 config/beszel.json，请检查文件和 JSON 格式')
  }
  const hub = config?.hub
  const baseUrl = URL.canParse(hub?.baseUrl) ? new URL(hub.baseUrl) : null
  const envNames = [hub?.usernameEnv, hub?.passwordEnv]
  if (hub?.tokenEnv !== undefined) envNames.push(hub.tokenEnv)
  if (!baseUrl || !['http:', 'https:'].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password
    || !envNames.every(name => typeof name === 'string' && /^[a-z_][a-z0-9_]*$/i.test(name) && !/^VITE_/i.test(name))) {
    throw new Error('config/beszel.json 的 Hub 地址或服务端环境变量名无效')
  }
  if (!Array.isArray(config.hosts)) throw new Error('config/beszel.json 缺少 hosts 列表')
  const hostIds = new Set()
  const systemIds = new Set()
  const hosts = config.hosts.map(entry => {
    const { hostId, systemId = null, displayName, ip, group, services = {}, serviceDisplayNames } = entry ?? {}
    if (typeof hostId !== 'string' || !hostId.trim() || hostIds.has(hostId)
      || (systemId !== null && (typeof systemId !== 'string' || !/^[a-z0-9]{15}$/i.test(systemId) || systemIds.has(systemId)))) {
      throw new Error('config/beszel.json 含无效主机、无效系统 ID 或重复映射')
    }
    if (!services || typeof services !== 'object' || Array.isArray(services)
      || Object.entries(services).some(([id, name]) => !MONITOR_SERVICE_IDS.has(id)
        || (name !== null && (typeof name !== 'string' || !name.trim())))) {
      throw new Error('config/beszel.json 的服务 ID 或容器名无效')
    }
    if (group !== undefined && (typeof group !== 'string' || !Object.hasOwn(HOST_RESOURCE_GROUPS, group))) {
      throw new Error('config/beszel.json 的主机分组无效')
    }
    const instanceNames = Object.fromEntries(Object.keys(services).map(id => [id, localizedNames(serviceDisplayNames?.[id])]))
    hostIds.add(hostId)
    if (systemId) systemIds.add(systemId)
    const host = { hostId, displayName: localizedNames(displayName, hostId), mapped: systemId !== null }
    if (typeof ip === 'string' && ip.trim()) host.ip = ip.trim()
    if (group !== undefined) host.group = group
    return { host, systemId, services, instanceNames }
  })
  return { baseUrl, hub, envNames, hosts }
}

function pocketBaseTime(time) {
  return new Date(time).toISOString().replace('T', ' ')
}

function metric(value) {
  return Number.isFinite(value) && value >= 0 ? value : null
}

function recordTime(value) {
  if (typeof value === 'number') return value
  return typeof value === 'string' ? Date.parse(value.replace(' ', 'T')) : NaN
}

function containerStatus(serviceId, record, now) {
  const updated = recordTime(record?.updated)
  if (!Number.isFinite(updated) || Math.abs(now - updated) >= 2 * MONITOR_REFRESH_INTERVAL_MS) return 'unknown'
  const state = typeof record.status === 'string' ? record.status.trim().toLowerCase() : ''
  if (record.health === 3 || /\bunhealthy\b|^(exited|dead|stopped|paused|removing)\b/.test(state)) return 'abnormal'
  if (record.health === 1 || /\bstarting\b|^(created|restarting)\b/.test(state)) return 'unknown'
  if (serviceId !== 'gateway' && (record.health === 2 || /\bhealthy\b/.test(state))) return 'normal'
  return /^(up|running)\b/.test(state) ? 'running' : 'unknown'
}

function containerNetworkRate(bytesPerSecond, legacyMiBPerSecond) {
  if (bytesPerSecond != null) return metric(bytesPerSecond)
  // Match the Hub's zero fallback for an existing container sample.
  const rate = metric(legacyMiBPerSecond ?? 0)
  return rate === null ? null : metric(rate * 1024 ** 2)
}

function containerHistory(records, name, start, end) {
  const points = new Map()
  for (const record of records) {
    const time = recordTime(record?.created)
    if (!Number.isFinite(time) || time < start || time > end || !Array.isArray(record.stats)) continue
    const stats = record.stats.find(container => container?.n === name)
    if (!stats) continue
    points.set(time, {
      collectedAt: new Date(time).toISOString(),
      cpuPercent: metric(stats.c),
      memoryUsedMiB: metric(stats.m),
      netRxBps: containerNetworkRate(stats.b?.[1], stats.nr),
      netTxBps: containerNetworkRate(stats.b?.[0], stats.ns),
    })
  }
  return [...points].sort(([first], [second]) => first - second).map(([, point]) => point)
}

function gibibytes(bytes, legacyGiB) {
  const value = metric(bytes)
  return value === null ? metric(legacyGiB) : value / (2 ** 30)
}

function normalizeHistory(records, start, end) {
  const samples = new Map()
  for (const record of records) {
    const time = recordTime(record?.created)
    if (!Number.isFinite(time) || time < start || time > end) continue
    const stats = record.stats
    samples.set(time, {
      collectedAt: new Date(time).toISOString(),
      cpuPercent: metric(stats?.cpu),
      cpuUserPercent: metric(stats?.cpub?.[0]),
      cpuSystemPercent: metric(stats?.cpub?.[1]),
      cpuIowaitPercent: metric(stats?.cpub?.[2]),
      memoryPercent: metric(stats?.mp),
      memoryUsedGiB: metric(stats?.mu),
      memoryTotalGiB: metric(stats?.m),
      memoryCacheGiB: gibibytes(stats?.mem?.[2], stats?.mb),
      swapUsedGiB: gibibytes(stats?.swap?.[1], stats?.su),
      swapTotalGiB: gibibytes(stats?.swap?.[0], stats?.s),
      diskPercent: metric(stats?.dp),
      diskUsedGiB: metric(stats?.du),
      diskTotalGiB: metric(stats?.d),
      diskReadBps: metric(stats?.dio?.[0]),
      diskWriteBps: metric(stats?.dio?.[1]),
      diskReadLatencyMs: metric(stats?.dios?.[3]),
      diskWriteLatencyMs: metric(stats?.dios?.[4]),
      netRxBps: metric(stats?.b?.[1]),
      netTxBps: metric(stats?.b?.[0]),
    })
  }
  return [...samples].sort(([first], [second]) => first - second).map(([, sample]) => sample)
}

function sendJson(response, status, body, time) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  if (time !== undefined) response.setHeader('Date', new Date(time).toUTCString())
  response.end(JSON.stringify(body))
}

const failedHost = host => ({
  ...host, connectionStatus: 'unknown', connectionError: true,
  sample: null, history: [], sampleError: true, historyError: true,
})

async function checkAbisMonitorSession(sessionUrl, authorization) {
  const expired = { status: 401, message: '登录状态已失效，请重新登录' }
  const forbidden = { status: 403, message: '没有监控查看权限' }
  const unavailable = { status: 502, message: '无法校验 ABIS 登录状态，请稍后重试' }
  if (!/^Bearer \S+$/i.test(authorization ?? '')) return expired
  try {
    const response = await fetch(sessionUrl, {
      headers: { Accept: 'application/json', Authorization: authorization },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    if (response.status === 401) return expired
    if (response.status === 403) return forbidden
    if (!response.ok) return unavailable
    const session = await response.json()
    if (session?.code === 401) return expired
    if (session?.code === 403) return forbidden
    if (session?.code !== 0 || !session.data?.account) return unavailable
    const { role } = session.data.account
    if (!Object.hasOwn(ROLE_PERMISSIONS, role) || !hasPermission(role, PERMISSION.MONITOR_VIEW)) return forbidden
    return null
  } catch {
    return unavailable
  }
}

/** 内网演示和构建预览共用同源监控接口。Hub 凭据留在服务端。 */
export function beszelHostResourcesPlugin(config, env, { abisTarget } = {}) {
  const sessionUrl = abisTarget ? new URL('/abis-admin/auth/session', abisTarget) : null
  const { baseUrl, hub, hosts } = config
  const roster = hosts.map(({ host }) => host)
  const mappings = hosts.filter(({ systemId }) => systemId).map(({ host, systemId }) => ({
    systemId,
    host: { id: host.hostId, name: host.displayName['zh-CN'], ...(host.ip ? { ip: host.ip } : {}) },
  }))
  const serviceHosts = hosts.flatMap(mapping => {
    const containers = Object.entries(mapping.services).filter(([, name]) => name !== null)
    return containers.length ? [{ ...mapping, services: Object.fromEntries(containers) }] : []
  })
  const identity = env[hub.usernameEnv]
  const password = env[hub.passwordEnv]
  const canLogin = Boolean(identity && password)
  let token = env[hub.tokenEnv]
  let pendingLogin
  const pending = new Map()

  async function hubJson(path, signal, options = {}) {
    const response = await fetch(new URL(path, baseUrl), { ...options, signal, redirect: 'error' })
    if (!response.ok) throw Object.assign(new Error('Beszel 读取失败'), { status: response.status })
    return response.json()
  }

  function signIn() {
    pendingLogin ??= hubJson('/api/collections/users/auth-with-password', AbortSignal.timeout(10000), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity, password }),
    }).then(session => {
      if (typeof session.token !== 'string' || !session.token) throw new Error('Beszel 登录未返回令牌')
      token = session.token
      return token
    }).finally(() => {
      pendingLogin = undefined
    })
    return pendingLogin
  }

  async function checkHost(systemId, sessionToken, signal) {
    const system = await hubJson(`/api/collections/systems/records/${systemId}?fields=id,status`, signal, {
      headers: { Authorization: sessionToken },
    })
    if (system.id !== systemId) throw new Error('Beszel 系统与主机映射不一致')
    return system.status
  }

  async function authorize(systemId, signal) {
    const reusedToken = Boolean(token)
    const current = token || await signIn()
    try {
      // PocketBase 可将无权读取的列表返回为空。先确认当前账号可读取映射的系统。
      const status = await checkHost(systemId, current, signal)
      return { sessionToken: current, status }
    } catch (error) {
      if (!reusedToken || !canLogin || ![401, 403, 404].includes(error.status)) throw error
      const updated = token !== current ? token : await signIn()
      const status = await checkHost(systemId, updated, signal)
      return { sessionToken: updated, status }
    }
  }

  async function readRecords(collection, params, sessionToken, signal, latestOnly = false) {
    const query = new URLSearchParams({ perPage: latestOnly ? '1' : '100', ...params })
    const records = []
    let pages = 1
    for (let page = 1; page <= pages; page++) {
      query.set('page', String(page))
      const result = await hubJson(`/api/collections/${collection}/records?${query}`, signal, {
        headers: { Authorization: sessionToken },
      })
      if (!Array.isArray(result.items)) throw new Error('Beszel 样本响应无效')
      records.push(...result.items)
      if (page === 1 && !latestOnly && Number.isInteger(result.totalPages)) pages = result.totalPages
    }
    return records
  }

  function timeFilter(systemId, type, start, end) {
    return `system = "${systemId}" && type = "${type}" && created >= "${pocketBaseTime(start)}" && created <= "${pocketBaseTime(end)}"`
  }

  async function readHistory(systemId, range, end, sessionToken, signal, latestOnly = false) {
    const { durationMs, type } = HOST_RESOURCE_RANGES[range]
    const start = end - durationMs
    const records = await readRecords('system_stats', {
      filter: timeFilter(systemId, type, start, end),
      sort: latestOnly ? '-created' : 'created', fields: SAMPLE_FIELDS,
    }, sessionToken, signal, latestOnly)
    return normalizeHistory(records, start, end)
  }

  async function readHost({ host, systemId }, range, end) {
    const signal = AbortSignal.timeout(10000)
    let session
    try {
      session = await authorize(systemId, signal)
    } catch {
      return failedHost(host)
    }
    const { sessionToken, status } = session
    const minutesOnly = range === DEFAULT_HOST_RESOURCE_RANGE
    const minutes = readHistory(systemId, DEFAULT_HOST_RESOURCE_RANGE, end, sessionToken, signal, !minutesOnly)
    const trend = minutesOnly ? minutes : readHistory(systemId, range, end, sessionToken, signal)
    const [current, history] = await Promise.allSettled([minutes, trend])
    return {
      ...host,
      connectionStatus: status === 'up' ? 'online' : status === 'down' ? 'offline' : 'unknown',
      sample: current.value?.at(-1) ?? null,
      history: history.value ?? [],
      ...(current.status === 'rejected' ? { sampleError: true } : {}),
      ...(history.status === 'rejected' ? { historyError: true } : {}),
    }
  }

  async function readResources(range) {
    const end = Math.floor(Date.now() / 1000) * 1000
    if (mappings.length && !token && !canLogin) {
      return { end, status: 503, body: { hosts: roster, items: mappings.map(({ host }) => failedHost(host)) } }
    }
    const items = await Promise.all(mappings.map(mapping => readHost(mapping, range, end)))
    const status = items.length && items.every(item => item.sampleError && item.historyError) ? 502 : 200
    return { end, status, body: { hosts: roster, items } }
  }

  async function readServiceHost({ systemId, services }, selected, range, end) {
    if (!systemId) return { current: new Map(), points: [], failed: false }
    const targets = new Set(Object.values(services))
    const selectedName = services[selected]
    const signal = AbortSignal.timeout(10000)
    let sessionToken
    try {
      if (!token && !canLogin) throw new Error('Beszel 凭据未设置')
      sessionToken = (await authorize(systemId, signal)).sessionToken
    } catch {
      return { current: new Map(), points: [], statusError: true, failed: Boolean(selectedName) }
    }
    const names = [...targets].map(name => `name = ${JSON.stringify(name)}`).join(' || ')
    const current = readRecords('containers', {
      filter: `system = "${systemId}" && (${names})`, sort: '-updated', fields: 'name,status,health,updated',
    }, sessionToken, signal)
    const { durationMs, type } = HOST_RESOURCE_RANGES[range]
    const start = end - durationMs
    const history = selectedName ? readRecords('container_stats', {
      filter: timeFilter(systemId, type, start, end), sort: 'created', fields: 'created,stats',
    }, sessionToken, signal) : []
    const [statuses, samples] = await Promise.allSettled([current, history])
    const records = new Map()
    for (const record of statuses.value ?? []) {
      if (targets.has(record?.name) && !records.has(record.name)) records.set(record.name, record)
    }
    return {
      current: records,
      statusError: statuses.status === 'rejected',
      points: containerHistory(samples.value ?? [], selectedName, start, end),
      failed: samples.status === 'rejected',
    }
  }

  async function readServiceHealth(selected, range) {
    const end = Date.now()
    const results = await Promise.all(serviceHosts.map(entry => readServiceHost(entry, selected, range, end)))
    const servicesById = new Map()
    const history = []
    let trendFailed = false
    serviceHosts.forEach(({ host, services, instanceNames }, index) => {
      const data = results[index]
      for (const [serviceId, name] of Object.entries(services)) {
        const record = data.current.get(name)
        const instanceDisplayName = instanceNames?.[serviceId]
        if (!servicesById.has(serviceId)) servicesById.set(serviceId, { serviceId, instances: [] })
        servicesById.get(serviceId).instances.push({
          hostId: host.hostId, displayName: host.displayName, ...(host.ip ? { ip: host.ip } : {}),
          ...(instanceDisplayName ? { instanceDisplayName } : {}),
          status: containerStatus(serviceId, record, end),
        })
        if (serviceId !== selected) continue
        history.push({ hostId: host.hostId, points: data.points, ...(data.failed ? { failed: true } : {}) })
        trendFailed ||= data.failed
      }
    })
    const fetchedAt = new Date(end).toISOString()
    const mappedResults = results.filter((_, index) => serviceHosts[index].systemId)
    const statusError = mappedResults.length > 0 && mappedResults.every(result => result.statusError)
    const body = { fetchedAt, items: [...servicesById.values()], ...(statusError ? { statusError: true } : {}) }
    if (selected) body.trend = { serviceId: selected, range, windowEnd: fetchedAt, history, ...(trendFailed ? { failed: true } : {}) }
    return { end, status: 200, body }
  }

  function mount(server) {
    server.middlewares.use(async (request, response, next) => {
      const path = request.url?.split('?')[0]
      const health = path === MONITOR_HEALTH_PATH
      if (!health && path !== HOST_RESOURCES_PATH) return next()
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET')
        return sendJson(response, 405, { message: '监控接口只接受 GET' })
      }
      if (['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) {
        return sendJson(response, 403, { message: '请从 ABIS 页面读取监控数据' })
      }
      const params = new URL(request.url, 'http://localhost').searchParams
      const ranges = params.getAll('range')
      const range = ranges[0] ?? DEFAULT_HOST_RESOURCE_RANGE
      if (ranges.length > 1 || !Object.hasOwn(HOST_RESOURCE_RANGES, range)) {
        return sendJson(response, 400, { message: health ? '容器趋势时间范围无效' : '主机资源时间范围无效' })
      }
      const serviceIds = health ? params.getAll('serviceId') : []
      const serviceId = serviceIds[0] ?? null
      if (serviceIds.length > 1 || (serviceId !== null && !MONITOR_SERVICE_IDS.has(serviceId))) {
        return sendJson(response, 400, { message: '服务 ID 无效' })
      }
      if (sessionUrl) {
        const denied = await checkAbisMonitorSession(sessionUrl, request.headers.authorization)
        if (denied) return sendJson(response, denied.status, { message: denied.message })
      }
      const key = health ? `${path}:${serviceId ?? ''}:${serviceId ? range : ''}` : `${path}:${range}`
      if (!pending.has(key)) {
        const reading = health ? readServiceHealth(serviceId, range) : readResources(range)
        pending.set(key, reading.finally(() => pending.delete(key)))
      }
      try {
        const { end, status, body } = await pending.get(key)
        sendJson(response, status, body, end)
      } catch {
        sendJson(response, 502, { message: health ? '读取服务状态失败，请稍后重试' : '读取主机资源失败，请稍后重试' })
      }
    })
  }

  return {
    name: 'abis-beszel-host-resources',
    apply: 'serve',
    configureServer: mount,
    configurePreviewServer: mount,
  }
}
