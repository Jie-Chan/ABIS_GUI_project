<script setup>
import { useRecordsTable } from '@/composables/useRecordsTable'
import { useWsqPreviews } from '@/composables/useWsqPreviews'
import QueryPanel from '@/components/QueryPanel.vue'
import RecordsFooter from '@/components/RecordsFooter.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import api from '@/api'
import { useMock } from '@/api/config'
import UiIcon from '@/components/UiIcon.vue'
import ApplicantListImages from '@/components/ApplicantListImages.vue'
import ApplicantDetailDrawer from '@/components/ApplicantDetailDrawer.vue'
import QueryDateRange from '@/components/QueryDateRange.vue'
import { emptyApplicantQuery, useApplicantListStore } from '@/stores/applicants'
import { useNavigationStore } from '@/stores/navigation'
import { createDisplayDateTimeFormatter } from '@/utils/datetime'
import { loadApplicantDisplayConfig } from '@/utils/applicantDisplay'
import { fingerprintSlots } from '@/utils/applicant'
import { t } from '@/locales'
import { applicantText } from '@/locales/applicants'
import { modalityLabel } from '@/locales/logs'

const router = useRouter()
const listStore = useApplicantListStore()
const navigation = useNavigationStore()
const displayConfig = ref(null)
const initialPageSize = computed(() => navigation.getPageSize('applicants', displayConfig.value?.defaultPageSize))
const { query, appliedQuery, timeRange } = storeToRefs(listStore)
const loading = ref(true), loadFailure = shallowRef(null), rows = ref([]), total = ref(0)
const fingerSlotsByUser = computed(() => new Map(rows.value.map(row => [row.userId, fingerprintSlots(row.records)])))
const thumbnailPreview = useWsqPreviews(() => [...fingerSlotsByUser.value.values()].flatMap(slots => (
  slots.map(slot => slot.record?.imageUrl)
)))
const error = computed(() => loadFailure.value ? loadFailure.value.message || applicantText('list.queryFailed') : '')
const formatApplicantTime = createDisplayDateTimeFormatter(useMock ? undefined : 'Asia/Shanghai')
const displayTime = value => formatApplicantTime(value, displayConfig.value?.dateTimeFormat)
const { tableRef, tableMaxHeight } = useRecordsTable(rows)
let listSequence = 0, detailSequence = 0, restoringSort = false
const drawerVisible = ref(false), detailLoading = ref(false), detailFailure = shallowRef(null), detail = ref(null), selectedUserId = ref('')
const detailError = computed(() => detailFailure.value ? detailFailure.value.message || applicantText('detail.loadFailed') : '')

function draftQuery() {
  return { ...query.value, userId: query.value.userId.trim(), startTime: timeRange.value?.[0] || '', endTime: timeRange.value?.[1] || '' }
}
function restoreSort() {
  restoringSort = true
  const snapshot = appliedQuery.value ?? query.value
  if (snapshot?.sortBy && snapshot.sortOrder) tableRef.value?.sort(snapshot.sortBy, snapshot.sortOrder)
  else tableRef.value?.clearSort()
  restoringSort = false
}
async function load(params = draftQuery()) {
  if (!displayConfig.value) return
  const snapshot = { ...params }
  const sequence = ++listSequence
  loading.value = true; loadFailure.value = null
  try {
    const result = await api.listApplicants(snapshot)
    if (sequence !== listSequence) return
    rows.value = result.items; total.value = result.total
    appliedQuery.value = snapshot
    query.value.page = snapshot.page; query.value.pageSize = snapshot.pageSize
    query.value.sortBy = snapshot.sortBy; query.value.sortOrder = snapshot.sortOrder
    navigation.setPageSize('applicants', snapshot.pageSize)
    return result
  } catch (e) {
    if (sequence !== listSequence) return
    loadFailure.value = e
  } finally {
    if (sequence === listSequence) {
      loading.value = false
      await nextTick()
      if (sequence === listSequence) restoreSort()
    }
  }
}
function search() { return load({ ...draftQuery(), page: 1 }) }
function reset() {
  if (!displayConfig.value) return
  query.value = { ...emptyApplicantQuery(), pageSize: initialPageSize.value, ...displayConfig.value.defaultSort }
  timeRange.value = []
  return load()
}
function changePage(page) { if (appliedQuery.value && page !== appliedQuery.value.page) return load({ ...appliedQuery.value, page }) }
function changePageSize(pageSize) {
  return load({ ...(appliedQuery.value ?? draftQuery()), page: 1, pageSize })
}
function changeSort({ prop, order }) {
  if (restoringSort || !appliedQuery.value) return
  const sortBy = order ? prop : '', sortOrder = order || ''
  if (sortBy === appliedQuery.value.sortBy && sortOrder === appliedQuery.value.sortOrder) return
  return load({ ...appliedQuery.value, page: 1, sortBy, sortOrder })
}
async function openDetail(userId, restoring = false) {
  if (!restoring) listStore.detailContext = { userId, tab: 'images', scroll: 0, restore: false }
  selectedUserId.value = userId; drawerVisible.value = true; detail.value = null; detailFailure.value = null; detailLoading.value = true
  const sequence = ++detailSequence
  try { const result = await api.getApplicant(userId); if (sequence === detailSequence) detail.value = result }
  catch (e) { if (sequence === detailSequence) detailFailure.value = e }
  finally { if (sequence === detailSequence) detailLoading.value = false }
}
function closeDetail() {
  drawerVisible.value = false
  listStore.detailContext.restore = false
  ++detailSequence
}
function clearClosedDetail() {
  if (drawerVisible.value) return
  detail.value = null
  detailFailure.value = null
  detailLoading.value = false
}
function viewChangeLogs(change) { return router.push({ name: 'logs', query: { userId: change.userId, requestId: change.requestId, returnTo: 'applicants' } }) }
async function restoreDetailPosition() {
  const context = listStore.detailContext
  if (!context.restore) return
  await nextTick()
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  if (drawerVisible.value && detail.value && listStore.detailContext === context) document.querySelector('.applicant-drawer .el-drawer__body')?.scrollTo(0, context.scroll)
}
onBeforeRouteLeave(() => {
  if (drawerVisible.value) listStore.detailContext = { ...listStore.detailContext, userId: selectedUserId.value,
    scroll: document.querySelector('.applicant-drawer .el-drawer__body')?.scrollTop || 0, restore: true }

  listStore.scroll = { y: window.scrollY, x: tableRef.value?.$el.querySelector('.el-scrollbar__wrap')?.scrollLeft || 0, bodyY: tableRef.value?.$el.querySelector('.el-scrollbar__wrap')?.scrollTop || 0, restore: true }
})
onMounted(async () => {
  const sequence = listSequence
  const config = await loadApplicantDisplayConfig()
  if (sequence !== listSequence) return
  displayConfig.value = config
  const restoring = listStore.scroll.restore && appliedQuery.value
  if (!restoring) query.value = { ...query.value, pageSize: initialPageSize.value, ...config.defaultSort }
  await load(restoring ? appliedQuery.value : draftQuery()); await nextTick()
  if (listStore.scroll.restore) {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    window.scrollTo(0, listStore.scroll.y)
    const wrapper = tableRef.value?.$el.querySelector('.el-scrollbar__wrap')
    if (wrapper) { wrapper.scrollLeft = listStore.scroll.x; wrapper.scrollTop = listStore.scroll.bodyY || 0 }
    listStore.scroll.restore = false
  }
  if (listStore.detailContext.restore && listStore.detailContext.userId) { await openDetail(listStore.detailContext.userId, true); await nextTick(); restoreDetailPosition() }
})
onBeforeUnmount(() => { ++listSequence; ++detailSequence })
</script>

<template>
  <div class="records-page applicants-page">
    <el-card>
      <QueryPanel>
      <el-alert v-if="error" :title="error" type="error" :closable="false" class="query-error" />
      <el-form :inline="true" class="applicant-filters query-filters" @submit.prevent="search">
        <el-form-item :label="applicantText('fields.userId')" class="applicant-id-filter"><el-input v-model.trim="query.userId" clearable :placeholder="applicantText('list.placeholder')" @keyup.enter="search" /></el-form-item>
        <el-form-item :label="applicantText('fields.enrolledAt')" class="enrollment-range"><QueryDateRange v-model="timeRange" /></el-form-item>
        <el-form-item class="query-actions">
          <el-button type="primary" :disabled="!displayConfig" @click="search"><UiIcon name="search" :size="16" />{{ t('common.search') }}</el-button>
          <el-button :disabled="!displayConfig" @click="reset">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
      </QueryPanel>
      <el-table ref="tableRef" :max-height="tableMaxHeight" :data="rows" row-key="userId" class="records-table applicant-table" v-loading="loading" :empty-text="applicantText(error ? 'list.retryQuery' : 'list.empty')" :default-sort="{ prop: appliedQuery?.sortBy || query.sortBy, order: appliedQuery?.sortOrder || query.sortOrder }" border scrollbar-always-on :scrollbar-tabindex="0" @sort-change="changeSort">
        <el-table-column prop="userId" :label="applicantText('fields.userId')" min-width="146" show-overflow-tooltip><template #default="{ row }"><span class="applicant-id">{{ row.userId }}</span></template></el-table-column>
        <el-table-column :label="modalityLabel('face')" width="80"><template #default="{ row }"><ApplicantListImages :records="row.records" feature="face" /></template></el-table-column>
        <el-table-column :label="modalityLabel('finger')" min-width="360"><template #default="{ row }"><ApplicantListImages feature="finger" :finger-slots="fingerSlotsByUser.get(row.userId)" :finger-preview="thumbnailPreview" /></template></el-table-column>
        <el-table-column prop="enrolledAt" :label="applicantText('fields.enrolledAt')" width="168" sortable="custom" show-overflow-tooltip><template #default="{ row }">{{ displayTime(row.enrolledAt) }}</template></el-table-column>
        <el-table-column prop="updatedAt" :label="applicantText('fields.updatedAt')" width="168" sortable="custom" show-overflow-tooltip><template #default="{ row }">{{ displayTime(row.updatedAt) }}</template></el-table-column>
        <el-table-column :label="applicantText('fields.operations')" width="108" fixed="right" align="center"><template #default="{ row }"><el-button link type="primary" @click="openDetail(row.userId)">{{ t('common.detail') }}</el-button></template></el-table-column>
      </el-table>
      <RecordsFooter :current-page="appliedQuery?.page || 1" :page-size="appliedQuery?.pageSize || initialPageSize" :total="total" @update:current-page="changePage" @update:page-size="changePageSize" />
    </el-card>
    <ApplicantDetailDrawer v-model="drawerVisible" :detail="detail" :loading="detailLoading" :error="detailError" :format-time="displayTime"
      :image-preview="displayConfig?.imagePreview" v-model:active-tab="listStore.detailContext.tab"
      @close="closeDetail" @closed="clearClosedDetail" @retry="openDetail(selectedUserId)" @change-log="viewChangeLogs" @opened="restoreDetailPosition" />
  </div>
</template>
<style scoped>
.query-error { margin-bottom: 12px; }
.applicant-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-bottom: 0; }.applicant-filters > .el-form-item { width: 220px; margin: 0; }.applicant-filters > .enrollment-range { width: 410px; }.applicant-filters > .query-actions { width: auto; }.applicant-filters :deep(.el-form-item__label) { white-space: nowrap; }.applicant-filters :deep(.el-form-item__content) { min-width: 0; flex: 1; }
.applicant-filters :deep(.el-select),.applicant-filters :deep(.el-date-editor) { width: 100%; }
.applicant-filters > .applicant-id-filter { width: 260px; }
.applicant-filters:lang(fr) > .applicant-id-filter { width: 308px; }
.applicant-filters:lang(fr) > .enrollment-range { width: 512px; }
.applicant-id { font-family: ui-monospace,SFMono-Regular,Consolas,monospace; font-weight: 600; }
@media(max-width:767px){.applicant-filters > .applicant-id-filter,.applicant-filters > .enrollment-range { width: 100%; }.applicant-filters > .el-form-item { width: 100%; }.applicant-table :deep(.el-table-fixed-column--right) { position: static !important; }.applicant-table :deep(.el-table-fixed-column--right::before) { display: none; }}
@media (max-width: 767px) {
  .applicant-filters:lang(fr) > .applicant-id-filter, .applicant-filters:lang(fr) > .enrollment-range { width: 100%; }
}
</style>
