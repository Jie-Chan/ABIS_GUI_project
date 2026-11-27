/**
 * 监控状态与轮询
 * 需求 1.3：界面按固定周期刷新，初版周期 1 分钟。
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import api from '@/api'
import { DEFAULT_HOST_RESOURCE_RANGE, HOST_RESOURCE_RANGES } from '@/constants/hostResources'
import { MONITOR_REFRESH_INTERVAL_MS } from '@/constants/monitor'
import { monitorText } from '@/locales/monitor'

export const useMonitorStore = defineStore('monitor', () => {
  const items = ref([])
  const fetchedAt = ref('')
  const lastSuccessfulStatusAt = ref('')
  const loading = ref(false)
  const error = ref('')
  const serviceId = ref(null)
  const rangeId = ref(DEFAULT_HOST_RESOURCE_RANGE)
  const trend = ref(null)
  const trendError = ref(false)
  const snapshots = new Map()

  let timer = null
  let pending = null

  function applyTrend(next, request) {
    const { serviceId, range, key } = request
    const previous = snapshots.get(key)
    const matches = next?.serviceId === serviceId && next.range === range && Number.isFinite(Date.parse(next.windowEnd))
      && Array.isArray(next.history) && next.history.every(series => Array.isArray(series?.points))
    trendError.value = !matches || Boolean(next.failed)
    if (!matches) {
      trend.value = previous ?? null
      return
    }
    if (next.failed && previous) {
      if (next.history.every(series => series.failed) || !next.history.some(series => series.failed || series.points.length)) {
        trend.value = previous
        return
      }
      const saved = new Map(previous.history.map(series => [series.hostId, series.points]))
      next = { ...next, history: next.history.map(series => series.failed && saved.has(series.hostId)
        ? { ...series, points: saved.get(series.hostId) }
        : series) }
    }
    trend.value = next
    if (!next.failed || next.history.some(series => series.points.length)) snapshots.set(key, next)
  }

  function refresh() {
    if (pending) return pending.promise
    const requestedService = serviceId.value
    const range = rangeId.value
    const controller = new AbortController()
    loading.value = true
    const request = { controller, serviceId: requestedService, range, key: `${requestedService}:${range}`, promise: null }
    pending = request
    request.promise = (async () => {
      try {
        const result = await api.getHealth({ serviceId: requestedService, range, signal: controller.signal })
        if (pending !== request) return
        items.value = result.items
        fetchedAt.value = result.fetchedAt
        if (!result.statusError) lastSuccessfulStatusAt.value = result.fetchedAt
        error.value = result.statusError ? monitorText('messages.servicesFailed') : ''
        if (requestedService) applyTrend(result.trend, request)
      } catch (e) {
        if (pending !== request) return
        error.value = e?.message || monitorText('messages.servicesFailed')
        items.value = items.value.map(item => ({ ...item, instances: item.instances.map(instance => ({ ...instance, status: 'unknown' })) }))
        if (requestedService) {
          trendError.value = true
          trend.value = snapshots.get(request.key) ?? null
        }
      } finally {
        if (pending === request) {
          pending = null
          loading.value = false
        }
      }
    })()
    return request.promise
  }

  /** 启动轮询（1 分钟）。组件卸载时务必调用 stop() */
  function start() {
    stop()
    const refreshed = refresh()
    timer = setInterval(refresh, MONITOR_REFRESH_INTERVAL_MS)
    return refreshed
  }

  function cancelRead() {
    pending?.controller.abort()
    pending = null
    loading.value = false
  }

  function refreshSelection() {
    cancelRead()
    trend.value = null
    trendError.value = false
    return refresh()
  }

  function selectService(id) {
    if (serviceId.value === id) return
    serviceId.value = id
    return refreshSelection()
  }

  function selectRange(id) {
    if (rangeId.value === id || !Object.hasOwn(HOST_RESOURCE_RANGES, id)) return
    rangeId.value = id
    return refreshSelection()
  }

  function stop() {
    cancelRead()
    serviceId.value = null
    rangeId.value = DEFAULT_HOST_RESOURCE_RANGE
    trend.value = null
    trendError.value = false
    snapshots.clear()
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }

  return { items, fetchedAt, lastSuccessfulStatusAt, loading, error, serviceId, rangeId, trend, trendError, refresh, selectService, selectRange, start, stop }
})
