<script setup>
import { useRecordsTable } from '@/composables/useRecordsTable'
import QueryPanel from '@/components/QueryPanel.vue'
import RecordsFooter from '@/components/RecordsFooter.vue'
import { useApplicantListStore } from '@/stores/applicants'
import { useNavigationStore } from '@/stores/navigation'
import { computed, ref, shallowRef, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import QueryDateRange from '@/components/QueryDateRange.vue'
import { useAppliedQuery } from '@/composables/useAppliedQuery'
import { ElMessage } from 'element-plus'
import api from '@/api'
import { useMock } from '@/api/config'
import UiIcon from '@/components/UiIcon.vue'
import RequestLogDrawer from '@/components/RequestLogDrawer.vue'
import { requestDuration, formatLogTime, projectRequest, isRequestComplete } from '@/utils/log'
import { consoleDisplayConfig } from '@/utils/consoleDisplay'
import { locale, t } from '@/locales'
import { logLabel, logText } from '@/locales/logs.js'
import { downloadBlob, timestampedName } from '@/utils/csv'
import {
  LOG_APIS,
  LOG_FEATURES,
  normalizeLogFeature,
  LOG_RESULTS,
  LOG_RESULT_TAG_TYPE,
  PUBLICATION_TYPE,
} from '@/constants/log'

const exporting = ref(false)
const now = ref(NaN)
const detailVisible = ref(false)
const detail = ref(null)
const detailLoading = ref(false)
const detailFailure = shallowRef(null)
const detailError = computed(() => detailFailure.value ? detailFailure.value.message || t('errors.logs.detail') : '')
let detailRequestId, detailRequest
let clockTimer, refreshTimer
let serverEpoch = NaN, receivedMonotonic = 0, clockRunning = false
let calibrationPending = false

function tickClock() {
  if (clockRunning) now.value = serverEpoch + Math.max(0, performance.now() - receivedMonotonic)
}
function pauseClock() { tickClock(); clockRunning = false }

const route = useRoute()
const router = useRouter()
const applicants = useApplicantListStore()
const navigation = useNavigationStore()
const logListConfig = consoleDisplayConfig.lists.logs
const english = computed(() => locale.value === 'en-US')
const canReturnToApplicant = computed(() => route.query.returnTo === 'applicants' && applicants.detailContext.restore && !!applicants.detailContext.userId)
function routeUserId() {
  const value = Array.isArray(route.query.userId) ? route.query.userId[0] : route.query.userId
  return typeof value === 'string' ? value.trim() : ''
}
function routeRequestIds() { const value = route.query.requestIds; return [...new Set((Array.isArray(value) ? value : value ? [value] : []).filter(id => typeof id === 'string' && id.trim()).map(id => id.trim()))] }
function routeRequestId() { const value = route.query.requestId; return typeof value === 'string' ? value.trim() : '' }
const emptyQuery = (userId = '') => ({
  page: 1,
  pageSize: navigation.getPageSize('logs', logListConfig.defaultPageSize),
  startTime: '',
  endTime: '',
  userId,
  requestId: routeRequestId(),
  api: '',
  feature: '',
  result: '',
  publication: '',
  ...logListConfig.defaultSort,
  requestIds: routeRequestIds(),
})
const hasRouteQuery = () => !!(routeUserId() || routeRequestId() || routeRequestIds().length)
const restored = !hasRouteQuery() && navigation.logs
const initialQuery = restored?.query ? { ...restored.query, pageSize: navigation.getPageSize('logs', logListConfig.defaultPageSize), requestIds: [...restored.query.requestIds] } : emptyQuery(routeUserId())
if (restored?.query && restored.query.pageSize !== initialQuery.pageSize) initialQuery.page = 1
const { query, appliedQuery, timeRange, rows, total, metadata, loading, refreshing, error, load, refresh, search, resetQuery: resetAppliedQuery, changePage, changePageSize } = useAppliedQuery({
  initialQuery,
  async fetchPage(params) {
    if (!useMock) return api.listLogs(params)
    // 已打开的详情可在翻页后继续读取，沿用列表接口而不改变当前查询。
    const requestId = detailVisible.value ? detail.value?.requestId : null
    const [page, selected] = await Promise.all([
      api.listLogs(params),
      requestId ? api.listLogs({ requestId, page: 1, pageSize: 1 }) : null,
    ])
    return { ...page, detailRequestId: requestId, detailItem: selected?.items[0] }
  },
  project: projectRequest,
  failureMessage: () => t('errors.logs.query'),
  refreshFailureMessage: () => t('errors.logs.stale'),
})
if (initialQuery.startTime || initialQuery.endTime) timeRange.value = [initialQuery.startTime, initialQuery.endTime]
const { tableRef, tableMaxHeight } = useRecordsTable(rows, { resetScroll: () => !refreshing.value })

watch(metadata, page => {
  serverEpoch = Date.parse(page.serverTime)
  receivedMonotonic = performance.now()
  now.value = serverEpoch
  clockRunning = Number.isFinite(serverEpoch) && !document.hidden && navigator.onLine !== false && !calibrationPending
  if (!Number.isFinite(serverEpoch) && hasUnfinished.value) error.value = t('errors.logs.serverTime')
  else if (navigator.onLine === false) error.value = t('errors.logs.offline')
  if (useMock && detailVisible.value && detail.value) {
    const selected = page.detailRequestId === detail.value.requestId ? page.detailItem : null
    const updated = selected || rows.value.find(row => row.requestId === detail.value.requestId)
    if (updated) detail.value = projectRequest(updated)
  }
}, { flush: 'sync' })
watch(error, value => { if (value) pauseClock() }, { flush: 'sync' })
watch(rows, async () => {
  if (!refreshing.value) return
  const snapshot = appliedQuery.value
  const body = tableRef.value?.$el.querySelector('.el-table__body-wrapper .el-scrollbar__wrap')
  const scroll = { x: body?.scrollLeft || 0, y: body?.scrollTop || 0 }
  await nextTick()
  if (loading.value || appliedQuery.value !== snapshot) return
  tableRef.value?.setScrollLeft(scroll.x)
  tableRef.value?.setScrollTop(scroll.y)
}, { flush: 'sync' })

const hasUnfinished = computed(() => rows.value.some(row => !isRequestComplete(row)) || (detailVisible.value && detail.value && !isRequestComplete(detail.value)))
async function refreshLive(force = false) {
  if (!active || document.hidden || navigator.onLine === false || !appliedQuery.value) return
  if (loading.value || refreshing.value) {
    if (force) calibrationPending = true
    return
  }
  if (!force && !calibrationPending && !hasUnfinished.value && !error.value) return
  calibrationPending = false
  const refreshDetail = !useMock && detailVisible.value && detail.value && !isRequestComplete(detail.value)
  await Promise.all([refresh(), refreshDetail ? loadDetail(true) : null])
}
function resumeLive() {
  pauseClock()
  calibrationPending = true
  refreshLive(true)
}
function visibilityChanged() {
  if (document.hidden) { pauseClock(); calibrationPending = true }
  else resumeLive()
}
function connectionLost() {
  pauseClock()
  calibrationPending = true
  error.value = t('errors.logs.offline')
}
watch([loading, refreshing], ([foreground, background]) => {
  if (!foreground && !background && calibrationPending) refreshLive(true)
})
const moreFilters = ref(false)
const publicationStatusLabel = computed(() => logText('columns.publication'))
const compactMedia = window.matchMedia('(min-width:768px) and (max-width:1199px)')
const narrowMedia = window.matchMedia('(max-width:767px)')
const compactDesktop = ref(compactMedia.matches)
const narrowTable = ref(narrowMedia.matches)
const updateCompact = () => { compactDesktop.value = compactMedia.matches; narrowTable.value = narrowMedia.matches }
const additionalCount = computed(() => (compactDesktop.value ? ['api', 'feature'] : ['api', 'feature', 'result', ...(useMock ? ['publication'] : [])]).filter(key => appliedQuery.value?.[key]).length)
const moreFiltersLabel = computed(() => {
  const label = logText(moreFilters.value ? 'filters.collapse' : 'filters.expand')
  return additionalCount.value ? logText('filters.withCount', { label, count: additionalCount.value }) : label
})
async function resetQuery() {
  moreFilters.value = false
  const defaults = emptyQuery()
  await resetAppliedQuery({ ...defaults, pageSize: appliedQuery.value?.pageSize || defaults.pageSize, userId: '', requestId: '', requestIds: [] })
}
async function changeSort({ order }) {
  if (!appliedQuery.value) return
  const sortOrder = order || appliedQuery.value.sortOrder
  if (sortOrder === appliedQuery.value.sortOrder) {
    if (!order) tableRef.value?.sort('receivedAt', sortOrder)
    return
  }
  await load({ ...appliedQuery.value, sortBy: 'receivedAt', sortOrder, page: 1 })
  tableRef.value?.sort('receivedAt', appliedQuery.value.sortOrder)
}
watch(appliedQuery, async snapshot => {
  if (!snapshot) return
  navigation.setPageSize('logs', snapshot.pageSize)
  query.value.sortBy = snapshot.sortBy
  query.value.sortOrder = snapshot.sortOrder
  await nextTick()
  tableRef.value?.sort('receivedAt', snapshot.sortOrder)
})
const columns = computed(() => {
  const all = {
    requestId: { label: logText('columns.requestId'), minWidth: 152 },
    userId: { label: logText('columns.userId'), minWidth: 104 },
    feature: { label: logText('columns.modality'), width: english.value ? 100 : 80, overflowTooltip: true },
    api: { label: logText('columns.apiType'), width: english.value ? 144 : 96 },
    receivedAt: { label: logText('columns.receivedAt'), width: 176, overflowTooltip: true },
    sourceIp: { label: logText('columns.sourceIp'), width: 144 },
    result: { label: logText('columns.result'), width: english.value ? 132 : 96 },
    publication: { label: publicationStatusLabel.value, width: english.value ? 142 : 108 },
    duration: { label: logText('columns.duration'), width: 128, overflowTooltip: true },
  }
  const order = narrowTable.value
    ? ['requestId', 'result', 'publication', 'receivedAt', 'userId', 'feature', 'api', 'sourceIp', 'duration']
    : compactDesktop.value
    ? ['requestId', 'receivedAt', 'result', 'publication', 'userId', 'feature', 'api', 'sourceIp', 'duration']
    : ['requestId', 'userId', 'feature', 'api', 'receivedAt', 'sourceIp', 'result', 'publication', 'duration']
  return order.map(key => ({ key, ...all[key] }))
})

const resultTagType = LOG_RESULT_TAG_TYPE
const modalityLabel = modality => logLabel('modalities', normalizeLogFeature(modality), modality || '—')
const apiTypeLabel = api => logLabel('apiTypes', api)

async function loadDetail(background = false) {
  if (background && detailRequest) return
  detailRequest?.abort()
  const request = new AbortController()
  detailRequest = request
  detailLoading.value = !background
  if (!background) detailFailure.value = null
  try {
    const record = await api.getLog(detailRequestId, { signal: request.signal })
    if (request.signal.aborted) return
    detail.value = record
    detailFailure.value = null
  } catch (e) {
    if (!request.signal.aborted) detailFailure.value = e
  } finally {
    if (detailRequest === request) {
      detailRequest = null
      detailLoading.value = false
    }
  }
}

function openDetail(row) {
  detailRequestId = row.requestId
  detail.value = useMock ? row : null
  detailVisible.value = true
  if (!useMock) loadDetail()
}

watch(detailVisible, visible => { if (!visible) detailRequest?.abort() })

async function handleExport() {
  exporting.value = true
  try {
    const blob = await api.exportLogs({ ...appliedQuery.value })
    downloadBlob(blob, timestampedName('abis_api_logs'))
    ElMessage.success(t('common.exportStarted'))
  } catch (e) {
    ElMessage.error(e.message || t('common.exportFailed'))
  } finally {
    exporting.value = false
  }
}

let active = true
onBeforeRouteLeave(() => {
  if (appliedQuery.value) {
    const body = tableRef.value?.$el.querySelector('.el-table__body-wrapper .el-scrollbar__wrap')
    navigation.logs = { query: { ...appliedQuery.value, requestIds: [...appliedQuery.value.requestIds] }, scroll: { x: body?.scrollLeft || 0, y: body?.scrollTop || 0 } }
  }
})
onMounted(async () => {
  compactMedia.addEventListener('change', updateCompact)
  narrowMedia.addEventListener('change', updateCompact)
  document.addEventListener('visibilitychange', visibilityChanged)
  window.addEventListener('online', resumeLive)
  window.addEventListener('offline', connectionLost)
  clockTimer = setInterval(tickClock, 1000)
  refreshTimer = setInterval(() => refreshLive(), 5000)
  await load()
  await nextTick()
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  if (active && restored?.scroll) {
    tableRef.value?.setScrollLeft(restored.scroll.x)
    tableRef.value?.setScrollTop(restored.scroll.y)
  }
})
onBeforeUnmount(() => {
  active = false
  detailRequest?.abort()
  clearInterval(clockTimer)
  clearInterval(refreshTimer)
  document.removeEventListener('visibilitychange', visibilityChanged)
  window.removeEventListener('online', resumeLive)
  window.removeEventListener('offline', connectionLost)
  compactMedia.removeEventListener('change', updateCompact)
  narrowMedia.removeEventListener('change', updateCompact)
})
watch(() => [route.query.userId, route.query.requestId, route.query.requestIds], () => {
  query.value = emptyQuery(routeUserId())
  timeRange.value = []
  load()
})
</script>

<template>
  <div class="records-page logs-page">
    <el-card>
      <QueryPanel>
      <el-button v-if="canReturnToApplicant" class="return-applicant" link type="primary" @click="router.push({ name: 'applicants' })">{{ logText('list.returnToApplicant') }}</el-button>
      <el-alert
        v-if="error"
        :title="error"
        type="error"
        :closable="false"
        style="margin-bottom: 12px"
      />

      <div v-if="query.requestIds.length" class="log-scope"><span>{{ logText('list.relatedRequests') }}</span><el-button link type="primary" @click="query.requestIds = []; search()">{{ logText('list.allApplicantRequests') }}</el-button></div>
      <el-form :inline="true" class="logs-filters query-filters" :class="{ 'is-english': english }" @submit.prevent="search">
        <div class="filter-row filter-row--primary">
        <el-form-item :label="logText('columns.requestId')" class="log-request-filter">
          <el-input v-model.trim="query.requestId" clearable :placeholder="logText('filters.requestPlaceholder')" @keyup.enter="search" />
        </el-form-item>
        <el-form-item :label="logText('columns.userId')" class="log-user-filter">
          <el-input v-model.trim="query.userId" clearable :placeholder="logText('filters.applicantPlaceholder')" @keyup.enter="search">
            <template #prefix><UiIcon name="search" :size="16" /></template>
          </el-input>
        </el-form-item>
        <el-form-item :label="logText('filters.timeRange')" class="log-time-filter">
          <QueryDateRange v-model="timeRange" />
        </el-form-item>

        </div>
        <el-button class="more-filters" link type="primary" :aria-expanded="moreFilters" @click="moreFilters = !moreFilters">{{ moreFiltersLabel }}</el-button>
        <div class="filter-row filter-row--secondary" :class="{ 'is-expanded': moreFilters }">
        <el-form-item :label="logText('columns.apiType')" class="log-api-filter">
          <el-select v-model="query.api" clearable :placeholder="t('common.all')" style="width: 240px">
            <el-option v-for="a in LOG_APIS" :key="a.key" :label="apiTypeLabel(a.key)" :value="a.key" />
          </el-select>
        </el-form-item>
        <el-form-item :label="logText('filters.modality')" class="log-feature-filter">
          <el-select v-model="query.feature" clearable :placeholder="t('common.all')" style="width: 120px">
            <el-option v-for="f in LOG_FEATURES" :key="f.key" :label="modalityLabel(f.key)" :value="f.key" />
          </el-select>
        </el-form-item>
        <el-form-item :label="logText('columns.result')" class="log-result-filter">
          <el-select v-model="query.result" clearable :placeholder="t('common.all')" style="width: 120px">
            <el-option v-for="r in LOG_RESULTS" :key="r.key" :label="logLabel('results', r.key)" :value="r.key" />
          </el-select>
        </el-form-item>
        <el-form-item :label="publicationStatusLabel" class="log-publication-filter">
          <el-select v-model="query.publication" :aria-label="publicationStatusLabel" :disabled="!useMock" clearable :placeholder="useMock ? t('common.all') : logText('filters.disabled')">
            <el-option v-for="key in ['published', 'pending', 'none']" :key="key" :value="key" :label="logLabel('publications', key)" />
          </el-select>
        </el-form-item>
        </div>
        <el-form-item class="log-actions">
          <el-button type="primary" @click="search"><UiIcon name="search" :size="16" />{{ t('common.search') }}</el-button>
          <el-button @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
      </QueryPanel>

      <el-table ref="tableRef" :max-height="tableMaxHeight" :data="rows" row-key="id" class="records-table request-table" v-loading="loading" :empty-text="logText(error ? 'list.searchFailed' : 'list.empty')" border scrollbar-always-on :scrollbar-tabindex="0" :default-sort="{ prop: 'receivedAt', order: initialQuery.sortOrder }" @sort-change="changeSort" @row-click="openDetail">
        <el-table-column v-for="column in columns" :key="column.key" :prop="column.key" :label="column.label" :min-width="column.minWidth" :width="column.width" :show-overflow-tooltip="column.overflowTooltip" :sortable="column.key === 'receivedAt' ? 'custom' : false" :sort-orders="['descending', 'ascending']">
          <template #default="{ row }">
            <el-tooltip v-if="['requestId', 'userId', 'sourceIp'].includes(column.key)" :content="row[column.key] || '—'" :disabled="!row[column.key]" :trigger="['hover', 'focus']">
              <span class="log-id" :tabindex="row[column.key] ? 0 : undefined">{{ row[column.key] || '—' }}</span>
            </el-tooltip>
            <template v-else-if="column.key === 'feature'">{{ modalityLabel(row.modality ?? row.feature) }}</template>
            <el-tooltip v-else-if="column.key === 'api'" :content="apiTypeLabel(row.api)" :trigger="['hover', 'focus']"><span class="log-operation" tabindex="0">{{ apiTypeLabel(row.api) }}</span></el-tooltip>
            <template v-else-if="column.key === 'receivedAt'">{{ formatLogTime(row.receivedAt) }}</template>
            <el-tag v-else-if="column.key === 'result'" :type="resultTagType[row.result]">{{ logLabel('results', row.result, logText('results.unknown')) }}</el-tag>
            <template v-else-if="column.key === 'publication'"><el-tag v-if="row.mode !== 'sync'" :type="PUBLICATION_TYPE[row.publication] || 'info'">{{ logLabel('publications', row.publication, '—') }}</el-tag><span v-else>-</span></template>
            <template v-else-if="column.key === 'duration'"><span class="duration-value">{{ requestDuration(row, now).text }}</span></template>
          </template>
        </el-table-column>
        <el-table-column :label="logText('columns.actions')" :width="english ? 108 : 88" fixed="right" align="center">
          <template #default="{ row }">
            <el-button link type="primary" @click.stop="openDetail(row)">{{ t('common.detail') }}</el-button>
          </template>
        </el-table-column>
      </el-table>

      <RecordsFooter
        :current-page="appliedQuery?.page || 1"
        :page-size="appliedQuery?.pageSize || 20"
        :total="total"
        @update:current-page="changePage"
        @update:page-size="changePageSize"
      >
        <el-tooltip :content="logText('list.exportTip')"><el-button :loading="exporting" :disabled="!appliedQuery" @click="handleExport"><UiIcon name="download" :size="16" />{{ t('common.exportCsv') }}</el-button></el-tooltip>
      </RecordsFooter>

    </el-card>

    <RequestLogDrawer v-model="detailVisible" :record="detail" :now="now" :loading="detailLoading" :error="detailError" @retry="loadDetail()" />
  </div>
</template>

<style scoped>
.return-applicant { margin-bottom: 8px; }
.log-id { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.log-id,.log-operation { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.duration-value { font-variant-numeric: tabular-nums; }
.request-table :deep(.el-table__row) { cursor: pointer; }
.logs-filters { display: grid; grid-template-columns: minmax(242px,1.1fr) minmax(260px,1.1fr) minmax(200px,.9fr) minmax(220px,1fr) auto; gap: 8px 10px; margin-bottom: 0; }
.filter-row { display: contents; }
.more-filters { display: none; }
.log-request-filter { grid-column: 1; grid-row: 1; }.log-user-filter { grid-column: 2; grid-row: 1; }.log-time-filter { grid-column: 3 / 5; grid-row: 1; }
.log-api-filter { grid-column: 1; grid-row: 2; }.log-feature-filter { grid-column: 2; grid-row: 2; }.log-result-filter { grid-column: 3; grid-row: 2; }.log-publication-filter { grid-column: 4; grid-row: 2; }.log-actions { grid-column: 5; grid-row: 2; justify-self: end; }
.logs-filters :deep(.el-form-item) { display: flex; align-items: center; margin: 0; min-width: 0; }
.logs-filters :deep(.el-form-item__label) { width: 64px; flex-shrink: 0; padding: 0 6px 0 0; justify-content: flex-start; line-height: 36px; height: 36px; white-space: nowrap; font-size: 13px; }
.logs-filters .log-user-filter :deep(.el-form-item__label),.logs-filters .log-feature-filter :deep(.el-form-item__label) { width: 76px; }
.logs-filters :deep(.el-form-item__content) { min-width: 0; flex: 1; }
.logs-filters :deep(.el-date-editor) { width: 100%; min-width: 0; }
.logs-filters :deep(.el-select) { width: 100% !important; }
.log-scope { display: flex; gap: 16px; flex-wrap: wrap; align-items: center; margin-bottom: 0; font-size: 13px; color: var(--abis-muted); }
.request-table :deep(.el-tag) { padding-inline: 6px; font-size: 12px; }
@media(min-width:768px) and (max-width:1199px) {
 .logs-filters { grid-template-columns: minmax(0,1fr) minmax(0,1fr) auto; }
 .filter-row--primary { display: contents; }
 .log-request-filter { grid-column: 1; grid-row: 1; }.log-user-filter { grid-column: 2; grid-row: 1; }
 .log-time-filter { grid-column: 1 / 3; grid-row: 2; }
 .more-filters { display: inline-flex; grid-column: 3; grid-row: 1; justify-self: end; }
 .logs-filters .log-api-filter,.logs-filters .log-feature-filter { display: none; }
 .filter-row--secondary.is-expanded .log-api-filter { display: flex; grid-column: 1; grid-row: 4; }
 .filter-row--secondary.is-expanded .log-feature-filter { display: flex; grid-column: 2 / 4; grid-row: 4; }
 .log-result-filter { grid-column: 1; grid-row: 3; }.log-publication-filter { grid-column: 2 / 4; grid-row: 3; }
 .logs-filters .log-publication-filter :deep(.el-select) { max-width: 160px; }
 .log-actions { grid-column: 3; grid-row: 2; }
}
@media(max-width:767px) {
 .logs-filters { grid-template-columns: minmax(0,1fr) auto; gap: 8px; }.filter-row--primary { display: contents; }
 .logs-filters :deep(.el-form-item) { grid-column: 1 / -1; grid-row: auto; }
 .more-filters { display: inline-flex; grid-column: 1; grid-row: 4; justify-self: start; }
 .logs-filters .log-actions { grid-column: 2; justify-self: end; grid-row: 4; }
 .filter-row--secondary { display: none; }.filter-row--secondary.is-expanded { display: grid; grid-column: 1 / -1; grid-row: 5; gap: 8px; }
 .logs-filters :deep(.el-form-item__label),.logs-filters .log-user-filter :deep(.el-form-item__label),.logs-filters .log-feature-filter :deep(.el-form-item__label) { width: 90px; }
}
@media(min-width:768px) and (max-width:959px) {
 .logs-filters { grid-template-columns: repeat(2,minmax(0,1fr)); }
 .log-time-filter,.log-result-filter { grid-column: 1 / -1; }
 .log-publication-filter { grid-column: 1; grid-row: 4; }
 .more-filters { grid-column: 1; grid-row: 5; justify-self: start; }
 .log-actions { grid-column: 2; grid-row: 5; }
 .filter-row--secondary.is-expanded .log-api-filter { grid-column: 1; grid-row: 6; }
 .filter-row--secondary.is-expanded .log-feature-filter { grid-column: 2; grid-row: 6; }
}
.logs-filters.is-english :deep(.el-form-item__label) { width: 116px; }
.dash { margin: 0 8px; color: #8c99ac; }
</style>
