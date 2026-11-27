<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowReactive, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import api from '@/api'
import HostMetricChart from '@/components/HostMetricChart.vue'
import MonitorDetailHeader from '@/components/MonitorDetailHeader.vue'
import MonitorRetryButton from '@/components/MonitorRetryButton.vue'
import MonitorStatusSummary from '@/components/MonitorStatusSummary.vue'
import UiIcon from '@/components/UiIcon.vue'
import { DEFAULT_HOST_RESOURCE_RANGE, HOST_RESOURCE_GROUPS, HOST_RESOURCE_RANGES } from '@/constants/hostResources'
import { MONITOR_REFRESH_INTERVAL_MS } from '@/constants/monitor'
import { formatMonitorDateTime, monitorLocale, monitorText } from '@/locales/monitor'
import { formatMetric, formatRate } from '@/utils/hostMetrics'
import { localDisplayName } from '@/utils/displayName'

const overview = computed(() => [
  { key: 'cpuPercent', label: monitorText('metrics.cpuPercent') },
  { key: 'memoryPercent', label: monitorText('metrics.memoryPercent') },
  { key: 'diskPercent', label: monitorText('metrics.diskPercent') },
  { key: 'netRxBps', label: monitorText('metrics.netReceive'), rate: true },
  { key: 'netTxBps', label: monitorText('metrics.netTransmit'), rate: true },
])
const blue = '#275bd7', teal = '#087e75', orange = '#bf5b0a', rose = '#bb3674'
const cpu = computed(() => ({
  id: 'cpu', title: monitorText('metrics.cpu'), fillOpacity: 0.4,
  series: [{ key: 'cpuPercent', label: monitorText('metrics.usage'), color: blue }],
  tooltipFields: [
    { key: 'cpuPercent', label: monitorText('metrics.totalUsage'), color: blue },
    { key: 'cpuUserPercent', label: monitorText('metrics.user') },
    { key: 'cpuSystemPercent', label: monitorText('metrics.kernel') },
    { key: 'cpuIowaitPercent', label: monitorText('metrics.ioWait') },
  ],
}))
const memory = computed(() => ({
  id: 'memory', title: monitorText('metrics.memory'), capacity: ['memoryUsedGiB', 'memoryTotalGiB'], fillOpacity: 0.4,
  series: [{ key: 'memoryPercent', label: monitorText('metrics.usage'), color: teal }],
  tooltipFields: [
    { key: 'memoryPercent', label: monitorText('metrics.usage'), color: teal },
    { key: 'memoryCacheGiB', label: monitorText('metrics.cache'), unit: 'GiB' },
    { key: 'swapUsedGiB', totalKey: 'swapTotalGiB', label: monitorText('metrics.swapUsedTotal'), unit: 'GiB' },
  ],
}))
const network = computed(() => ({
  id: 'network', title: monitorText('metrics.network'), unit: 'B/s', fillOpacity: 0.2,
  series: [
    { key: 'netRxBps', label: monitorText('metrics.receive'), color: teal },
    { key: 'netTxBps', label: monitorText('metrics.transmit'), color: rose },
  ],
}))
const diskOptions = [
  { id: 'throughput', get label() { return monitorText('metrics.throughput') }, unit: 'B/s', keys: ['diskReadBps', 'diskWriteBps'] },
  { id: 'latency', get label() { return monitorText('metrics.latency') }, unit: 'ms', keys: ['diskReadLatencyMs', 'diskWriteLatencyMs'], get emptyText() { return monitorText('messages.noLatency') } },
]
const hostStatus = {
  online: { get label() { return monitorText('status.online') }, category: 'normal' },
  offline: { get label() { return monitorText('status.offline') }, category: 'abnormal' },
  unknown: { get label() { return monitorText('status.unknown') }, category: 'unknown' },
  unmapped: { get label() { return monitorText('status.unmapped') }, category: 'unmapped' },
  readFailed: { get label() { return monitorText('status.readFailed') }, category: 'read-failed' },
}
const groupByPrefix = { algorithm: 'algorithm', database: 'storage', postgresql: 'storage', minio: 'storage' }

const route = useRoute()
const targetId = computed(() => route.query.hostId)
const directory = shallowRef(null)
const selectedHostId = ref(null)
const highlightedStatus = ref('all')
const directoryCollapsed = ref(false)
const fadeDirectoryIn = ref(false)
let hostAtCollapse = null
const multipleHosts = computed(() => (directory.value?.length ?? 0) > 1)
const directoryToggleLabel = computed(() => monitorText(directoryCollapsed.value ? 'actions.expandDirectory' : 'actions.collapseDirectory'))
const roster = ref(null)
const detailContent = ref(null)
const rangeId = ref(DEFAULT_HOST_RESOURCE_RANGE)
const range = computed(() => HOST_RESOURCE_RANGES[rangeId.value])
const diskModes = reactive(new Map())
const diskMode = computed(() => diskModes.get(selectedHostId.value) ?? diskOptions[0])
const metrics = computed(() => [cpu.value, memory.value, {
  id: 'disk', title: monitorText('metrics.disk'), capacity: ['diskUsedGiB', 'diskTotalGiB'], fillOpacity: 0.3,
  unit: diskMode.value.unit, emptyText: diskMode.value.emptyText,
  series: [
    { key: diskMode.value.keys[0], label: monitorText('metrics.read'), color: blue },
    { key: diskMode.value.keys[1], label: monitorText('metrics.write'), color: orange },
  ],
}, network.value])

const resources = shallowReactive(new Map())
const loadFailed = ref(false)
const loading = ref(false)
const hosts = computed(() => (directory.value ?? []).map(host => {
  const resource = resources.get(host.hostId)
  const status = !host.mapped ? 'unmapped' : resource?.connectionError === true ? 'readFailed' : resource?.connectionStatus
  const prefix = host.hostId.split('-')[0]
  const defaultGroup = Object.hasOwn(groupByPrefix, prefix) ? groupByPrefix[prefix] : 'application'
  const group = Object.hasOwn(HOST_RESOURCE_GROUPS, host.group)
    ? host.group : defaultGroup
  return {
    ...host, group, name: localDisplayName(host.displayName, monitorLocale(), host.hostId),
    status: Object.hasOwn(hostStatus, status) ? hostStatus[status] : hostStatus.unknown,
  }
}))
const groups = computed(() => Object.entries(HOST_RESOURCE_GROUPS).map(([id, label]) => ({
  id, label, hosts: hosts.value.filter(host => host.group === id),
})).filter(group => group.hosts.length))
const summary = computed(() => [
  { key: 'all', label: monitorText('status.all'), count: directory.value ? hosts.value.length : null },
  ...[hostStatus.online, hostStatus.offline, hostStatus.unmapped].map(({ category: key, label }) => ({
    key, label,
    count: directory.value ? hosts.value.filter(host => host.status.category === key).length : null,
  })),
])
const failureCount = computed(() => hosts.value.filter(host => host.status.category === 'read-failed').length)
const allHostsReadFailed = computed(() => multipleHosts.value && loadFailed.value && failureCount.value === hosts.value.length)
const failureNote = computed(() => failureCount.value && !allHostsReadFailed.value
  ? monitorText('messages.failedHosts', { count: failureCount.value }) : '')
const pageFeedback = computed(() => {
  if (allHostsReadFailed.value) return monitorText('messages.allHostsReadFailed', { count: failureCount.value })
  if (loadFailed.value) return monitorText('messages.hostsFailed')
  return directory.value ? '' : monitorText('messages.loading')
})

const selectedHost = computed(() => hosts.value.find(host => host.hostId === selectedHostId.value))
const unknownHost = computed(() => hosts.value.length > 0 && targetId.value !== undefined && !selectedHost.value)
const selectedResource = computed(() => resources.get(selectedHostId.value))
const sample = computed(() => selectedResource.value?.sample ?? null)
const stale = computed(() => sample.value && ['stale', 'failed'].includes(selectedResource.value?.sampleState))
const collectionLabel = computed(() => sample.value
  ? monitorText(stale.value ? 'messages.lastCollectedAt' : 'messages.collectedAt', {
    time: formatMonitorDateTime(sample.value.collectedAt),
  })
  : monitorText(loading.value ? 'messages.loadingSample' : 'messages.noSamples'))
const trend = computed(() => selectedResource.value?.trends[rangeId.value])
const chartWindowEnd = computed(() => trend.value?.windowEnd ?? Date.now())
const failure = computed(() => {
  if (loadFailed.value) return ''
  if (selectedResource.value?.sampleState === 'failed') return monitorText('messages.hostsFailed')
  return trend.value?.failed ? monitorText('messages.hostTrendFailed') : ''
})
const trendMessage = computed(() => {
  if (trend.value?.history?.length) return undefined
  if (trend.value?.failed || loadFailed.value) return monitorText('messages.noTrend')
  return monitorText(!trend.value && loading.value ? 'messages.loadingTrend' : 'messages.noWindowData')
})

function highlightClass(status) {
  if (highlightedStatus.value === 'all') return
  return status.category === highlightedStatus.value ? 'is-highlighted' : 'is-dimmed'
}

function overviewValue({ key, rate }) {
  const value = sample.value?.[key]
  return rate ? formatRate(value) : formatMetric(value, '%')
}

function acceptSample(previous, item, end) {
  const saved = previous?.sample ?? null
  if (item.sampleError) return { sample: saved, sampleState: 'failed' }
  const sampleTime = Date.parse(item?.sample?.collectedAt)
  if (!Number.isFinite(sampleTime)) {
    return { sample: saved, sampleState: saved ? 'stale' : 'empty' }
  }
  const expired = end - sampleTime >= 2 * MONITOR_REFRESH_INTERVAL_MS
  if (saved && (expired || sampleTime < Date.parse(saved.collectedAt))) return { sample: saved, sampleState: 'stale' }
  return { sample: item.sample, sampleState: expired ? 'stale' : 'ready' }
}

function acceptRead({ hosts, items, windowEnd }, requestedRange) {
  const responseEnd = Date.parse(windowEnd)
  const end = Number.isFinite(responseEnd) ? responseEnd : Date.now()
  const mapped = new Set(hosts.filter(host => host.mapped).map(host => host.hostId))
  for (const id of resources.keys()) {
    if (!mapped.has(id)) resources.delete(id)
  }
  for (const item of items) {
    const previous = resources.get(item.id)
    const minute = acceptSample(previous, item, end)
    const savedTrend = previous?.trends[requestedRange]
    const keepTrend = savedTrend?.history?.length && (item.historyError
      || minute.sampleState !== 'ready' && (requestedRange === DEFAULT_HOST_RESOURCE_RANGE || !item.history.length))
    const nextTrend = keepTrend ? savedTrend : { history: item.history, windowEnd: end }
    resources.set(item.id, {
      ...minute, connectionStatus: item.connectionStatus, connectionError: item.connectionError === true,
      trends: { ...previous?.trends, [requestedRange]: { ...nextTrend, failed: Boolean(item.historyError) } },
    })
  }
  loadFailed.value = items.length > 0 && items.every(item => item.sampleError && item.historyError)
  directory.value = hosts
}

function failRead(requestedRange) {
  loadFailed.value = true
  for (const [id, entry] of resources) {
    resources.set(id, {
      ...entry, connectionStatus: 'unknown', connectionError: true, sampleState: 'failed',
      trends: { ...entry.trends, [requestedRange]: { ...entry.trends[requestedRange], failed: true } },
    })
  }
}

function selectHost(id) {
  if (selectedHostId.value === id) return
  selectedHostId.value = id
  if (detailContent.value) detailContent.value.scrollTop = 0
}

watch([targetId, directory], ([id, entries], [previousId]) => {
  if (!entries || id === previousId && entries.some(host => host.hostId === selectedHostId.value)) return
  const next = id === undefined ? entries.find(host => host.mapped) ?? entries[0] : entries.find(host => host.hostId === id)
  selectHost(next?.hostId ?? null)
}, { flush: 'sync' })

async function revealHost(id) {
  if (!id || directoryCollapsed.value || !window.matchMedia('(min-width: 840px)').matches) return
  await nextTick()
  if (selectedHostId.value !== id || directoryCollapsed.value) return
  const row = Array.from(roster.value?.querySelectorAll('[data-host-id]') ?? []).find(item => item.dataset.hostId === id)
  row?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

watch(selectedHostId, id => {
  if (targetId.value === id) revealHost(id)
})

function toggleDirectory(event) {
  const opening = directoryCollapsed.value
  const mouseClick = event.detail > 0 && (!event.pointerType || event.pointerType === 'mouse')
  fadeDirectoryIn.value = opening && mouseClick
  directoryCollapsed.value = !opening
  if (!opening) hostAtCollapse = selectedHostId.value
  else if (selectedHostId.value !== hostAtCollapse) revealHost(selectedHostId.value)
}

let request
let timer
async function refresh() {
  if (unknownHost.value || request) return
  const current = new AbortController()
  const requestedRange = rangeId.value
  request = current
  loading.value = true
  try {
    const result = await api.getHostResources({ range: requestedRange, signal: current.signal })
    if (request === current) acceptRead(result, requestedRange)
  } catch {
    if (request === current) failRead(requestedRange)
  } finally {
    if (request === current) {
      request = undefined
      loading.value = false
    }
  }
}

function cancelRead() {
  request?.abort()
  request = undefined
  loading.value = false
}

function stop() {
  clearInterval(timer)
  cancelRead()
}

function start() {
  stop()
  if (unknownHost.value) return
  refresh()
  timer = setInterval(refresh, MONITOR_REFRESH_INTERVAL_MS)
}

onMounted(start)
watch(unknownHost, start)
watch(rangeId, () => {
  cancelRead()
  refresh()
}, { flush: 'sync' })
onBeforeUnmount(stop)
</script>

<template>
  <section class="host-resources monitor-workspace" :class="{ 'has-directory': multipleHosts }"
    :aria-label="monitorText('nav.hosts')">
    <MonitorStatusSummary v-if="multipleHosts" v-model="highlightedStatus" :label="monitorText('accessibility.hostSummary')" :items="summary"
      :note="failureNote" :message="pageFeedback"
      :failed="loadFailed" :loading="loading" @retry="refresh" />

    <div class="host-layout" :class="{ 'has-directory': multipleHosts, 'has-visible-directory': multipleHosts && !directoryCollapsed }">
      <MonitorDetailHeader v-if="multipleHosts" class="host-layout-header"
        :title="selectedHost?.name || monitorText('nav.hosts')" :failure="failure"
        :range-id="selectedHost?.mapped ? rangeId : undefined" :loading="loading" @update:range-id="rangeId = $event" @retry="refresh">
        <template #leading>
          <button type="button" class="roster-toggle monitor-action"
            :aria-label="directoryToggleLabel" :title="directoryToggleLabel" :aria-expanded="!directoryCollapsed"
            aria-controls="host-directory" @click="toggleDirectory">
            <UiIcon name="menu" :size="16" />
            <UiIcon class="roster-toggle-arrow" name="arrow" :size="12" />
          </button>
        </template>
        <span v-if="selectedHost?.ip" class="host-ip">{{ selectedHost.ip }}</span>
      </MonitorDetailHeader>
      <div v-if="multipleHosts" class="host-directory-clip">
        <aside id="host-directory" class="host-directory monitor-panel" :inert="directoryCollapsed"
          :aria-label="monitorText('accessibility.directory')">
          <div ref="roster" class="host-roster monitor-panel-body" :class="{ 'fade-in': fadeDirectoryIn }">
            <section v-for="group in groups" :key="group.id" class="host-group" :aria-label="group.label">
              <ul>
                <li v-for="host in group.hosts" :key="host.hostId" :data-host-id="host.hostId">
                  <button type="button" class="host-row host-toggle" :class="highlightClass(host.status)"
                    :data-status="host.status.category" :aria-pressed="selectedHostId === host.hostId"
                    aria-controls="host-detail" @click="selectHost(host.hostId)">
                    <span class="host-name" :title="host.name">{{ host.name }}</span>
                    <span class="host-status" :data-status="host.status.category">{{ host.status.label }}</span>
                  </button>
                </li>
              </ul>
            </section>
          </div>
        </aside>
      </div>

      <section id="host-detail" class="host-detail monitor-panel" :aria-label="monitorText('accessibility.hostDetail')">
        <div v-if="!multipleHosts && pageFeedback" class="host-page-feedback monitor-feedback" :class="{ 'is-error': loadFailed }">
          <span role="status">{{ pageFeedback }}</span>
          <MonitorRetryButton v-if="loadFailed" :loading="loading" @retry="refresh" />
        </div>
        <MonitorDetailHeader v-if="selectedHost && !multipleHosts" :title="selectedHost.name" :failure="failure"
          :range-id="selectedHost.mapped ? rangeId : undefined" :loading="loading" @update:range-id="rangeId = $event" @retry="refresh">
          <span v-if="selectedHost.ip" class="host-ip">{{ selectedHost.ip }}</span>
          <span class="host-status" :data-status="selectedHost.status.category">{{ selectedHost.status.label }}</span>
        </MonitorDetailHeader>
        <div ref="detailContent" class="host-detail-content monitor-panel-body">
          <template v-if="selectedHost?.mapped">
            <p class="detail-collection" role="status" :class="{ 'is-stale': stale }">
              <time v-if="sample" :datetime="sample.collectedAt">{{ collectionLabel }}</time>
              <template v-else>{{ collectionLabel }}</template>
            </p>
            <dl class="host-readings" :aria-label="monitorText('accessibility.overview')">
              <div v-for="field in overview" :key="field.key" class="host-metric" :data-metric="field.key">
                <dt>{{ field.label }}</dt>
                <dd class="host-metric-value">{{ overviewValue(field) }}</dd>
              </div>
            </dl>
            <div class="metric-grid" :aria-label="monitorText('accessibility.hostCharts', { range: range.label })">
              <HostMetricChart v-for="metric in metrics" :key="selectedHostId + ':' + rangeId + ':' + metric.id" v-bind="metric"
                :sample="sample" :history="trend?.history ?? []" :window-end="chartWindowEnd" :range="range"
                :empty-text="trendMessage || metric.emptyText">
                <template v-if="metric.id === 'disk'" #controls>
                  <div class="disk-modes" role="group" :aria-label="monitorText('accessibility.diskModes')">
                    <button v-for="option in diskOptions" :key="option.id" type="button"
                      :aria-pressed="diskMode.id === option.id" @click="diskModes.set(selectedHostId, option)">{{ option.label }}</button>
                  </div>
                </template>
              </HostMetricChart>
            </div>
          </template>
          <el-empty v-else-if="selectedHost" :description="monitorText('messages.unmappedHost')" />
          <el-empty v-else-if="unknownHost" :description="monitorText('messages.unrecognizedHost')" />
          <el-empty v-else-if="directory" :description="monitorText('messages.noHosts')" />
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.host-resources :deep(.monitor-retry) {
  padding: 4px 8px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: #fff;
}
.host-resources :deep(.monitor-retry:hover:enabled) {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-7);
}
.host-layout {
  --directory-gap: 16px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  min-height: 0;
}
.host-layout > .host-layout-header {
  grid-column: 1 / -1;
  min-height: 48px;
  margin-block-end: 8px;
  padding: 8px 12px;
  border: 1px solid var(--abis-border);
  border-radius: 8px;
  background: #fff;
}
.roster-toggle {
  flex: none;
  width: 36px;
  gap: 2px;
  padding: 0;
}
.roster-toggle:hover { background: var(--el-color-primary-light-8); }
.roster-toggle[aria-expanded="true"] .roster-toggle-arrow { transform: rotate(180deg); }
.host-directory-clip { display: grid; min-width: 0; min-height: 0; overflow: clip; }
.host-directory { visibility: hidden; }
.has-visible-directory .host-directory { visibility: visible; }
.host-roster { padding: 8px; opacity: 0; }
.has-visible-directory .host-roster { opacity: 1; }
@media (prefers-reduced-motion: no-preference) {
  .host-roster.fade-in { transition: opacity 150ms cubic-bezier(0.23, 1, 0.32, 1); }
}
.host-group + .host-group { margin-top: 12px; }
.host-group ul { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.host-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-height: 42px;
  padding: 8px 10px;
  border: 0;
  border-radius: 5px;
  background: #fff;
  color: var(--el-text-color-primary);
  font-size: 13px;
  text-align: start;
}
.host-row:hover, .host-row[aria-pressed="true"] { background: #edf3ff; }
.host-row[aria-pressed="true"], .host-row.is-highlighted { box-shadow: inset 3px 0 var(--el-color-primary); }
.host-row.is-highlighted { background: #edf3ff; }
.host-row.is-highlighted[data-status="normal"] {
  background: var(--el-color-success-light-9);
  box-shadow: inset 3px 0 var(--el-color-success);
}
.host-row.is-highlighted[data-status="abnormal"] {
  background: var(--el-color-danger-light-9);
  box-shadow: inset 3px 0 var(--el-color-danger);
}
.host-row.is-dimmed { background: var(--el-fill-color-light); color: var(--abis-muted); }
.host-row.is-dimmed[aria-pressed="true"] { box-shadow: inset 3px 0 var(--el-color-primary-light-5); }
.host-row:focus-visible { outline-offset: -2px; }
.host-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.host-status { display: inline-flex; align-items: center; gap: 4px; flex: none; color: var(--el-color-info); font-size: 12px; }
.host-status::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.host-status[data-status="normal"] { color: var(--el-color-success); }
.host-status[data-status="abnormal"] { color: var(--el-color-danger); }
.host-status[data-status="read-failed"] { color: var(--el-color-warning); }
.host-ip, .detail-collection { color: var(--abis-muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.host-detail-content { background: #f8faff; }
.host-page-feedback { flex: none; padding: 10px 16px; border-bottom: 1px solid var(--abis-border); }
.detail-collection { margin: 0 0 10px; }
.detail-collection.is-stale { color: var(--el-color-warning); }
.host-readings { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; margin: 0 0 14px; }
.host-metric { min-width: 0; padding: 8px 10px; border: 1px solid var(--abis-border); border-radius: 6px; background: #fff; }
.host-metric dt { color: var(--abis-muted); font-size: 12px; overflow-wrap: anywhere; }
.host-metric-value { margin: 4px 0 0; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.metric-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.disk-modes { display: inline-flex; gap: 2px; padding: 2px; border-radius: 6px; background: #edf1f7; }
.disk-modes button { padding: 4px 9px; border: 0; border-radius: 4px; background: transparent; color: var(--abis-muted); font-size: 12px; }
.disk-modes button[aria-pressed="true"] { background: #fff; color: var(--el-color-primary-dark-2); box-shadow: 0 1px 2px #182c5426; font-weight: 600; }
@media (min-width: 840px) {
  .host-resources { grid-template-rows: minmax(0, 1fr); }
  .host-resources.has-directory { grid-template-rows: auto minmax(0, 1fr); }
  .host-layout { grid-template-rows: minmax(0, 1fr); }
  .host-layout.has-directory {
    --directory-width: clamp(252px, 22vw, 288px);
    grid-template-columns: 0px minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    column-gap: 0px;
  }
  .host-layout.has-visible-directory { grid-template-columns: var(--directory-width) minmax(0, 1fr); column-gap: var(--directory-gap); }
  .host-directory-clip { grid-template-rows: minmax(0, 1fr); }
  .host-directory { width: var(--directory-width); }
}
@media (max-width: 839px) {
  .roster-toggle-arrow { transform: rotate(90deg); }
  .roster-toggle[aria-expanded="true"] .roster-toggle-arrow { transform: rotate(-90deg); }
  .host-directory-clip {
    grid-template-rows: minmax(0, 0fr);
    margin-block-end: 0px;
  }
  .has-visible-directory .host-directory-clip { grid-template-rows: minmax(0, 1fr); margin-block-end: var(--directory-gap); }
  .metric-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 520px) {
  .host-layout { --directory-gap: 12px; }
  .host-layout > .host-layout-header { gap: 6px 8px; }
  .host-layout-header :deep(.detail-identity) {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 2px 8px;
  }
  .host-layout-header .host-ip { grid-column: 2; }
  .host-readings { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (prefers-reduced-motion: reduce) {
  .host-layout, .host-directory-clip, .host-directory, .host-roster, .roster-toggle-arrow { transition: none; }
}
</style>
