<script setup>
import { useRecordsTable } from '@/composables/useRecordsTable'
import QueryPanel from '@/components/QueryPanel.vue'
import RecordsFooter from '@/components/RecordsFooter.vue'
import { useApplicantListStore } from '@/stores/applicants'
import { useNavigationStore } from '@/stores/navigation'
import { computed, ref, shallowRef, watch, onMounted, onBeforeUnmount, nextTick, useId } from 'vue'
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
import { apiTypeLabel, logLabel, logText, modalityLabel } from '@/locales/logs.js'
import { downloadBlob, timestampedName } from '@/utils/csv'
import { describeQueryFilters } from '@/utils/queryFilters'
import {
  LOG_APIS,
  LOG_FEATURES,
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
const wideLabels = computed(() => locale.value !== 'zh-CN')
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
const { query, appliedQuery, timeRange, rows, total, metadata, loading, refreshing, queryError, refreshError, load, refresh, search, resetQuery: resetAppliedQuery, changePage, changePageSize } = useAppliedQuery({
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
const { tableRef, tableMaxHeight, measureTableHeight } = useRecordsTable(rows, { resetScroll: () => !refreshing.value })
const requestIdPrefix = useId()
const appliedFilters = computed(() => {
  const filters = appliedQuery.value
  if (!filters) return ''
  return describeQueryFilters(filters, [
    [logText('columns.requestId'), filters.requestId],
    [logText('filters.relatedRequestIds'), filters.requestIds?.join(', ')],
    [logText('columns.userId'), filters.userId],
    [logText('columns.apiType'), filters.api && apiTypeLabel(filters.api)],
    [logText('columns.modality'), filters.feature && modalityLabel(filters.feature)],
    [logText('columns.result'), filters.result && logLabel('results', filters.result)],
    [logText('columns.publication'), useMock && filters.publication && logLabel('publications', filters.publication)],
  ])
})

watch(metadata, page => {
  serverEpoch = Date.parse(page.serverTime)
  receivedMonotonic = performance.now()
  now.value = serverEpoch
  clockRunning = Number.isFinite(serverEpoch) && !document.hidden && navigator.onLine !== false && !calibrationPending
  if (!Number.isFinite(serverEpoch) && hasUnfinished.value) refreshError.value = t('errors.logs.serverTime')
  else if (navigator.onLine === false) refreshError.value = t('errors.logs.offline')
  if (useMock && detailVisible.value && detail.value) {
    const selected = page.detailRequestId === detail.value.requestId ? page.detailItem : null
    const updated = selected || rows.value.find(row => row.requestId === detail.value.requestId)
    if (updated) detail.value = projectRequest(updated)
  }
}, { flush: 'sync' })
watch([queryError, refreshError], errors => { if (errors.some(Boolean)) pauseClock() }, { flush: 'sync' })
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
  if (!force && !calibrationPending && !hasUnfinished.value && !refreshError.value) return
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
  refreshError.value = t('errors.logs.offline')
}
watch([loading, refreshing], ([foreground, background]) => {
  if (!foreground && !background && calibrationPending) refreshLive(true)
})
const moreFilters = ref(false)
watch(moreFilters, async () => {
  await nextTick()
  const pageWidth = document.documentElement.clientWidth
  measureTableHeight()
  await nextTick()
  // 滚动条占用的宽度变化可能让筛选项重新换行。
  if (document.documentElement.clientWidth !== pageWidth) measureTableHeight()
})
const moreFiltersId = useId()
const additionalFilters = ['api', 'feature', 'result', ...(useMock ? ['publication'] : [])]
const publicationStatusLabel = computed(() => logText('columns.publication'))
const publicationHintRef = ref(null)

function dismissPublicationHint(event) {
  if (event.key === 'Escape') publicationHintRef.value?.hide(event)
}

const compactMedia = window.matchMedia('(min-width:768px) and (max-width:1199px)')
const narrowMedia = window.matchMedia('(max-width:767px)')
const compactDesktop = ref(compactMedia.matches)
const narrowTable = ref(narrowMedia.matches)
const updateCompact = () => { compactDesktop.value = compactMedia.matches; narrowTable.value = narrowMedia.matches }
const additionalCount = computed(() => additionalFilters.filter(key => appliedQuery.value?.[key]).length)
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
    requestId: { label: logText('columns.requestId'), minWidth: 138 },
    userId: { label: logText('columns.userId'), minWidth: 100 },
    feature: { label: logText('columns.modality'), width: 80, overflowTooltip: true },
    api: { label: logText('columns.apiType'), width: 124 },
    receivedAt: { label: logText('columns.receivedAt'), width: 160, overflowTooltip: true },
    sourceIp: { label: logText('columns.sourceIp'), width: 134 },
    result: { label: logText('columns.result'), width: 122 },
    publication: { label: publicationStatusLabel.value, width: 142 },
    duration: { label: logText('columns.duration'), minWidth: 68, overflowTooltip: true },
  }
  const order = narrowTable.value
    ? ['requestId', 'result', 'publication', 'receivedAt', 'userId', 'feature', 'api', 'sourceIp', 'duration']
    : compactDesktop.value
    ? ['requestId', 'receivedAt', 'result', 'publication', 'userId', 'feature', 'api', 'sourceIp', 'duration']
    : ['requestId', 'userId', 'feature', 'api', 'receivedAt', 'sourceIp', 'result', 'publication', 'duration']
  return order.map(key => ({ key, ...all[key] }))
})

const resultTagType = LOG_RESULT_TAG_TYPE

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
  if (!appliedQuery.value || exporting.value) return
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
  if (!useMock) document.addEventListener('keydown', dismissPublicationHint)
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
  document.removeEventListener('keydown', dismissPublicationHint)
  window.removeEventListener('online', resumeLive)
  window.removeEventListener('offline', connectionLost)
  compactMedia.removeEventListener('change', updateCompact)
  narrowMedia.removeEventListener('change', updateCompact)
})
watch(() => [route.query.userId, route.query.requestId, route.query.requestIds], () => {
  query.value = emptyQuery(routeUserId())
  moreFilters.value = false
  timeRange.value = []
  load()
})
</script>

<template>
  <div class="records-page logs-page">
    <el-card>
      <QueryPanel :error="queryError || refreshError" :retained-filters="queryError ? appliedFilters : ''">
      <el-button v-if="canReturnToApplicant" class="return-applicant" link type="primary" @click="router.push({ name: 'applicants' })">{{ logText('list.returnToApplicant') }}</el-button>

      <div v-if="query.requestIds.length" class="log-scope"><span>{{ logText('list.relatedRequests') }}</span><el-button link type="primary" @click="query.requestIds = []; search()">{{ logText('list.allApplicantRequests') }}</el-button></div>
      <el-form :inline="true" class="logs-filters query-filters" :class="{ 'wide-labels': wideLabels }" @submit.prevent="search">
        <div class="filter-row filter-row--primary">
          <el-form-item :label="logText('columns.requestId')" class="log-request-filter">
            <el-input v-model.trim="query.requestId" clearable :placeholder="logText('filters.requestPlaceholder')" @keyup.enter="search" />
          </el-form-item>
          <el-form-item :label="logText('columns.userId')" class="log-user-filter">
            <el-input v-model.trim="query.userId" clearable :placeholder="logText('filters.applicantPlaceholder')" @keyup.enter="search" />
          </el-form-item>
          <el-form-item :label="logText('filters.timeRange')" class="log-time-filter">
            <QueryDateRange v-model="timeRange" />
          </el-form-item>
        </div>
        <div class="log-actions">
          <el-button class="more-filters" link type="primary" :aria-expanded="moreFilters" :aria-controls="moreFiltersId" @click="moreFilters = !moreFilters">{{ moreFiltersLabel }}</el-button>
          <div class="log-query-buttons">
            <el-button type="primary" @click="search"><UiIcon name="search" :size="16" />{{ t('common.search') }}</el-button>
            <el-button @click="resetQuery">{{ t('common.reset') }}</el-button>
          </div>
        </div>
        <div v-show="moreFilters" :id="moreFiltersId" class="filter-row filter-row--secondary">
          <el-form-item :label="logText('columns.apiType')" class="log-api-filter">
            <el-select v-model="query.api" clearable :placeholder="t('common.all')">
              <el-option v-for="a in LOG_APIS" :key="a.key" :label="apiTypeLabel(a.key)" :value="a.key" />
            </el-select>
          </el-form-item>
          <el-form-item :label="logText('columns.modality')" class="log-feature-filter">
            <el-select v-model="query.feature" clearable :placeholder="t('common.all')">
              <el-option v-for="f in LOG_FEATURES" :key="f.key" :label="modalityLabel(f.key)" :value="f.key" />
            </el-select>
          </el-form-item>
          <el-form-item :label="logText('columns.result')" class="log-result-filter">
            <el-select v-model="query.result" clearable :placeholder="t('common.all')">
              <el-option v-for="r in LOG_RESULTS" :key="r.key" :label="logLabel('results', r.key)" :value="r.key" />
            </el-select>
          </el-form-item>
          <el-form-item :label="publicationStatusLabel" class="log-publication-filter">
            <el-select v-model="query.publication" :aria-label="publicationStatusLabel" :disabled="!useMock"
              :suffix-icon="useMock ? undefined : ''" clearable :placeholder="useMock ? t('common.all') : logText('filters.disabled')">
              <el-option v-for="key in ['published', 'pending', 'none']" :key="key" :value="key" :label="logLabel('publications', key)" />
            </el-select>
            <el-tooltip v-if="!useMock" ref="publicationHintRef" :content="logText('filters.publicationHint')"
              :disabled="!moreFilters" :trigger="['hover', 'focus']" :trigger-keys="[]"
              placement="top" popper-class="publication-filter-tooltip">
              <span class="publication-filter-help" role="img" tabindex="0" :aria-label="logText('filters.publicationHintLabel')">
                <UiIcon name="info" :size="16" />
              </span>
            </el-tooltip>
          </el-form-item>
        </div>
      </el-form>
      </QueryPanel>

      <el-table ref="tableRef" :max-height="tableMaxHeight" :data="rows" row-key="id" class="records-table request-table" v-loading="loading" :empty-text="logText(queryError && !appliedQuery ? 'list.searchFailed' : 'list.empty')" border scrollbar-always-on :scrollbar-tabindex="0" :default-sort="{ prop: 'receivedAt', order: initialQuery.sortOrder }" @sort-change="changeSort">
        <el-table-column v-for="column in columns" :key="column.key" :prop="column.key" :label="column.label" :min-width="column.minWidth" :width="column.width" :show-overflow-tooltip="column.overflowTooltip" :sortable="column.key === 'receivedAt' ? 'custom' : false" :sort-orders="['descending', 'ascending']">
          <template #default="{ row, $index }">
            <el-tooltip v-if="column.key === 'requestId'" :content="row.requestId || '—'" :disabled="!row.requestId">
              <span :id="row.requestId ? `${requestIdPrefix}-${$index}` : undefined" class="log-id">{{ row.requestId || '—' }}</span>
            </el-tooltip>
            <span v-else-if="column.key === 'userId' || column.key === 'sourceIp'" class="log-id">{{ row[column.key] || '—' }}</span>
            <template v-else-if="column.key === 'feature'">{{ modalityLabel(row.feature ?? row.modality) }}</template>
            <span v-else-if="column.key === 'api'" class="log-operation">{{ apiTypeLabel(row.api) }}</span>
            <template v-else-if="column.key === 'receivedAt'">{{ formatLogTime(row.receivedAt) }}</template>
            <el-tag v-else-if="column.key === 'result'" :type="resultTagType[row.result]">{{ logLabel('results', row.result, logText('results.unknown')) }}</el-tag>
            <template v-else-if="column.key === 'publication'"><el-tag v-if="row.mode !== 'sync'" :type="PUBLICATION_TYPE[row.publication] || 'info'">{{ logLabel('publications', row.publication, '—') }}</el-tag><span v-else>-</span></template>
            <template v-else-if="column.key === 'duration'"><span class="duration-value">{{ requestDuration(row, now).text }}</span></template>
          </template>
        </el-table-column>
        <el-table-column :label="logText('columns.actions')" width="104" fixed="right" align="center">
          <template #default="{ row, $index }">
            <el-button link type="primary" :aria-describedby="row.requestId ? `${requestIdPrefix}-${$index}` : undefined" @click="openDetail(row)">{{ t('common.detail') }}</el-button>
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
        <el-tooltip :content="t('common.queryResults.exportScope', { filters: appliedFilters })" :disabled="!appliedQuery"
          :trigger="['hover', 'focus']" :trigger-keys="[]" popper-class="query-export-scope">
          <el-button :loading="exporting" :disabled="!appliedQuery" @click="handleExport"><UiIcon name="download" :size="16" />{{ t('common.exportCsv') }}</el-button>
        </el-tooltip>
      </RecordsFooter>

    </el-card>

    <RequestLogDrawer v-model="detailVisible" :record="detail" :now="now" :loading="detailLoading" :error="detailError" @retry="loadDetail()" />
  </div>
</template>

<style scoped>
.return-applicant { margin-bottom: 8px; }
.log-id { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; cursor: text; user-select: all; }
.log-id,.log-operation { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.duration-value { font-variant-numeric: tabular-nums; }
.logs-page .request-table { --abis-table-cell-padding: 6px; }
.logs-filters { --filter-label-width: 76px; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 8px 12px; margin-bottom: 0; }
.logs-filters.wide-labels { --filter-label-width: 88px; }
.filter-row { align-items: center; gap: 8px 12px; }
.filter-row--primary { display: flex; }
.log-request-filter, .log-user-filter { flex: 1 1 224px; }
.log-request-filter, .log-api-filter { --filter-label-width: 0px; }
.log-time-filter { flex: 1.6 1 442px; }
.filter-row--secondary { display: flex; flex-wrap: wrap; grid-column: 1; container: log-extra-filters / inline-size; }
.log-api-filter { --select-width: 112px; }
.log-feature-filter { --select-width: 88px; }
.log-result-filter { --select-width: 124px; }
.log-publication-filter { --select-width: 140px; }
.log-publication-filter :deep(.el-select__wrapper.is-disabled) { padding-inline-end: 32px; }
.publication-filter-help {
  position: absolute;
  inset-block: 0;
  inset-inline-end: 4px;
  margin-block: auto;
  inline-size: 24px;
  block-size: 24px;
  display: grid;
  place-items: center;
  border-radius: 4px;
  color: var(--abis-muted);
  cursor: help;
}
.publication-filter-help:hover, .publication-filter-help:focus-visible { color: var(--el-color-primary-dark-2); }
.publication-filter-help:focus-visible { outline: 2px solid var(--el-color-primary); }
:global(.publication-filter-tooltip.el-fade-in-linear-enter-from),
:global(.publication-filter-tooltip.el-fade-in-linear-leave-active) { pointer-events: none; }
.wide-labels .log-api-filter { --select-width: 168px; }
.wide-labels .log-feature-filter { --select-width: 120px; }
.wide-labels .log-result-filter { --select-width: 152px; }
.wide-labels .log-publication-filter { --select-width: 176px; }
.log-actions, .log-query-buttons { display: flex; align-items: center; gap: 8px; }
.log-actions { justify-content: flex-end; justify-self: end; flex-wrap: wrap; max-width: 100%; }
.log-query-buttons :deep(.el-button + .el-button) { margin: 0; }
.logs-filters :deep(.el-form-item) { display: flex; align-items: center; margin: 0; min-width: 0; }
.logs-filters :deep(.el-form-item__label) {
  min-width: var(--filter-label-width);
  flex-shrink: 0;
  padding: 0 12px 0 0;
  justify-content: flex-end;
  line-height: 36px;
  height: 36px;
  white-space: nowrap;
  font-size: 13px;
}
.logs-filters :deep(.el-form-item__content) { min-width: 0; flex: 1; }
.filter-row--secondary :deep(.el-form-item) { flex: 1 1 auto; max-width: 100%; }
.filter-row--secondary :deep(.el-form-item__content) { width: var(--select-width); }
.logs-filters :deep(.el-date-editor), .logs-filters :deep(.el-select) { width: 100%; min-width: 0; }
.log-scope { display: flex; gap: 16px; flex-wrap: wrap; align-items: center; margin-bottom: 0; font-size: 13px; color: var(--abis-muted); }
.request-table :deep(.el-tag) { padding-inline: 6px; font-size: 12px; }
@container log-extra-filters (max-width: 804px) {
  .filter-row--secondary :deep(.el-form-item) { flex-basis: max(calc(50% - 6px), min(100%, 240px)); }
}
@container log-extra-filters (max-width: 1080px) {
  .wide-labels .filter-row--secondary :deep(.el-form-item) { flex-basis: max(calc(50% - 6px), min(100%, 288px)); }
}
@media (max-width: 1499px) {
  .logs-filters.wide-labels { grid-template-columns: minmax(0, 1fr); }
  .wide-labels .filter-row--primary { flex-wrap: wrap; }
}
@media (max-width: 1279px) {
  .logs-filters { grid-template-columns: minmax(0, 1fr); }
  .filter-row--primary { flex-wrap: wrap; }
}
@media (max-width: 767px) {
  .log-request-filter, .log-time-filter, .log-user-filter { flex-basis: 100%; }
  .log-actions { justify-self: stretch; }
  .log-actions .more-filters { margin-inline-end: auto; }
}
</style>
