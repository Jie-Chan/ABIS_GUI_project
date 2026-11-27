import { DEFAULT_HOST_RESOURCE_RANGE, HOST_RESOURCES_PATH } from '@/constants/hostResources'
import { MONITOR_HEALTH_PATH, MONITOR_INSTANCE_STATUSES, MONITOR_SERVICE_IDS } from '@/constants/monitor'
import { SESSION_EXPIRED_EVENT, TOKEN_KEY } from './config'
import { LocalizedError, managementError } from './errors'

async function readMonitor(path, signal, token) {
  const headers = { Accept: 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  let response
  try {
    response = await fetch(path, { signal, headers })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new LocalizedError('errors.network')
  }
  if (response.status === 401 && token && token === localStorage.getItem(TOKEN_KEY)) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }
  const json = response.headers.get('Content-Type')?.includes('application/json') ? await response.json().catch(error => {
    if (signal?.aborted) throw error
    return null
  }) : null
  return { response, json }
}

export async function readHealth({ serviceId, range = DEFAULT_HOST_RESOURCE_RANGE, signal } = {}, token) {
  let path = MONITOR_HEALTH_PATH
  if (serviceId) {
    const params = new URLSearchParams({ serviceId })
    if (range !== DEFAULT_HOST_RESOURCE_RANGE) params.set('range', range)
    path += `?${params}`
  }
  const { response, json } = await readMonitor(path, signal, token)
  const fallback = 'errors.operations.monitorHealth.INTERNAL_ERROR'
  if (!response.ok) throw managementError(json, { url: path, status: response.status, fallback })
  if (typeof json?.fetchedAt !== 'string' || !Number.isFinite(Date.parse(json.fetchedAt)) || !Array.isArray(json.items)
    || !json.items.every(item => MONITOR_SERVICE_IDS.has(item?.serviceId) && Array.isArray(item.instances)
      && item.instances.every(instance => typeof instance?.hostId === 'string'
        && typeof instance.displayName?.['zh-CN'] === 'string' && MONITOR_INSTANCE_STATUSES.has(instance.status)))) {
    throw new LocalizedError(fallback)
  }
  return { fetchedAt: json.fetchedAt, items: json.items, trend: json.trend, statusError: json.statusError === true }
}

export async function readHostResources({ range = DEFAULT_HOST_RESOURCE_RANGE, signal } = {}, token) {
  const path = range === DEFAULT_HOST_RESOURCE_RANGE ? HOST_RESOURCES_PATH : `${HOST_RESOURCES_PATH}?${new URLSearchParams({ range })}`
  const { response, json } = await readMonitor(path, signal, token)
  const hosts = json?.hosts
  const items = json?.items
  const fallback = 'errors.operations.hostResources.INTERNAL_ERROR'
  if (!response.ok && !Array.isArray(hosts)) throw managementError(json, { url: path, status: response.status, fallback })
  if (!Array.isArray(hosts) || !hosts.every(host => typeof host?.hostId === 'string'
    && typeof host.displayName?.['zh-CN'] === 'string' && typeof host.mapped === 'boolean')
    || new Set(hosts.map(host => host.hostId)).size !== hosts.length) throw new LocalizedError('errors.response.hostDirectory')
  const mapped = new Set(hosts.filter(host => host.mapped).map(host => host.hostId))
  const valid = Array.isArray(items) && items.every(item => mapped.has(item?.id)
    && Array.isArray(item.history) && (item.sample === null || typeof item.sample?.collectedAt === 'string'))
  if (!valid || new Set(items.map(item => item.id)).size !== items.length) throw new LocalizedError(fallback)
  const mappedFailure = [502, 503].includes(response.status) && items.length
    && items.every(item => item.sampleError && item.historyError)
  if (!response.ok && !mappedFailure) throw managementError(json, { url: path, status: response.status, fallback })
  return { hosts, items, windowEnd: response.headers.get('Date') }
}
