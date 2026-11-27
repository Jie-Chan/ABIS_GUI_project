<script setup>
import { useRecordsTable } from '@/composables/useRecordsTable'
import QueryPanel from '@/components/QueryPanel.vue'
import RecordsFooter from '@/components/RecordsFooter.vue'
import { computed, ref, onMounted, watch, nextTick } from 'vue'
import QueryDateRange from '@/components/QueryDateRange.vue'
import UiIcon from '@/components/UiIcon.vue'
import { useAppliedQuery } from '@/composables/useAppliedQuery'
import { useNavigationStore } from '@/stores/navigation'
import { ElMessage } from 'element-plus'
import api from '@/api'
import { downloadBlob, timestampedName } from '@/utils/csv'
import { describeQueryFilters } from '@/utils/queryFilters'
import {
  AUDIT_ACTION, AUDIT_ACTIONS, AUDIT_RESULT, AUDIT_RESULTS, normalizeAuditAction, normalizeAuditResult,
  normalizeAuditFailure, normalizeAuditRole, normalizeAuditThresholdTarget, normalizeAuditAccountStatus,
  parseAuditThresholdChange,
} from '@/constants/audit'
import { consoleDisplayConfig } from '@/utils/consoleDisplay'
import { createDisplayDateTimeFormatter } from '@/utils/datetime'
import { t } from '@/locales'

const exporting = ref(false)
const navigation = useNavigationStore()
const auditListConfig = consoleDisplayConfig.lists.audits
const formatAuditTime = createDisplayDateTimeFormatter(undefined, { preserveSourceTime: true })
const displayTime = value => formatAuditTime(value, auditListConfig.dateTimeFormat)
const auditText = key => t(`audits.${key}`)
const field = key => auditText(`fields.${key}`)
const label = (group, value) => value ? t(`audits.${group}.${value}`, {}, value) : '—'

function auditRecord(row) {
  return {
    ...row,
    action: normalizeAuditAction(row.action),
    role: normalizeAuditRole(row.role || row.roleLabel),
    result: normalizeAuditResult(row.result),
    failureCategory: normalizeAuditFailure(row.failureCategory),
  }
}

const initialQuery = {
  page: 1, pageSize: navigation.getPageSize('audits', auditListConfig.defaultPageSize),
  operator: '', action: '', result: '', ...auditListConfig.defaultSort,
}
const { query, appliedQuery, timeRange, rows, total, loading, queryError, load, search, resetQuery: resetAppliedQuery, changePage, changePageSize } = useAppliedQuery({
  initialQuery, fetchPage: params => api.listAudits(params), project: auditRecord, failureMessage: () => auditText('queryFailed'),
})
const appliedFilters = computed(() => {
  const filters = appliedQuery.value
  if (!filters) return ''
  return describeQueryFilters(filters, [
    [field('operator'), filters.operator],
    [field('action'), filters.action && label('actions', filters.action)],
    [field('result'), filters.result && label('results', filters.result)],
  ])
})
const { tableRef, tableMaxHeight } = useRecordsTable(rows)
function resetQuery() { return resetAppliedQuery({ ...initialQuery, pageSize: appliedQuery.value?.pageSize || query.value.pageSize }) }
async function changeSort({ order }) {
  if (!appliedQuery.value) return
  const currentOrder = appliedQuery.value.sortOrder
  const sortOrder = order || currentOrder
  if (sortOrder === currentOrder) {
    // 原生箭头重复点击会清空 order；审计时间仅在正序/倒序间切换。
    if (!order) tableRef.value?.sort('operatedAt', currentOrder)
    return
  }
  await load({ ...appliedQuery.value, sortBy: 'operatedAt', sortOrder, page: 1 })
  tableRef.value?.sort('operatedAt', appliedQuery.value.sortOrder)
}
watch(appliedQuery, async snapshot => {
  if (!snapshot) return
  navigation.setPageSize('audits', snapshot.pageSize)
  query.value.sortBy = snapshot.sortBy
  query.value.sortOrder = snapshot.sortOrder
  await nextTick()
  tableRef.value?.sort('operatedAt', snapshot.sortOrder)
})

const detailVisible = ref(false)
const detail = ref(null)
const changeActions = new Set([
  AUDIT_ACTION.UPDATE_THRESHOLD,
  AUDIT_ACTION.CREATE_ACCOUNT,
  AUDIT_ACTION.UPDATE_ACCOUNT,
  AUDIT_ACTION.ENABLE_ACCOUNT,
  AUDIT_ACTION.DISABLE_ACCOUNT,
  AUDIT_ACTION.DELETE_ACCOUNT,
])
const detailShowsChanges = computed(() => changeActions.has(detail.value?.action))

function detailValue(value) {
  return value === undefined || value === null || value === '' ? '—' : value
}

function targetLabel(row) {
  return row.action === AUDIT_ACTION.UPDATE_THRESHOLD
    ? label('thresholdTargets', normalizeAuditThresholdTarget(row.target))
    : detailValue(row.target)
}

function accountStatusLabel(value) {
  return t(`accounts.status.${normalizeAuditAccountStatus(value)}`, {}, '')
}

function changeLabel(row, field) {
  const value = row[field]
  if (row.action === AUDIT_ACTION.UPDATE_THRESHOLD) {
    const thresholds = parseAuditThresholdChange(value)
    if (thresholds) return t('audits.thresholdChange', thresholds)
  }
  if (row.action === AUDIT_ACTION.ENABLE_ACCOUNT || row.action === AUDIT_ACTION.DISABLE_ACCOUNT) {
    return accountStatusLabel(value) || detailValue(value)
  }
  if (row.action === AUDIT_ACTION.CREATE_ACCOUNT && typeof value === 'string') {
    const parts = value.split(' / ')
    if (parts.length === 2) {
      const role = t(`audits.roles.${normalizeAuditRole(parts[0])}`, {}, '')
      const status = accountStatusLabel(parts[1])
      if (role && status) return t('audits.accountChange', { role, status })
    }
  }
  return detailValue(value)
}

const resultTagType = { [AUDIT_RESULT.SUCCESS]: 'success', [AUDIT_RESULT.FAILURE]: 'danger' }

function openDetail(row) {
  detail.value = row
  detailVisible.value = true
}

async function handleExport() {
  if (!appliedQuery.value || exporting.value) return
  exporting.value = true
  try {
    const blob = await api.exportAudits({ ...appliedQuery.value })
    downloadBlob(blob, timestampedName('abis_audit'))
    ElMessage.success(t('common.exportStarted'))
  } catch (e) {
    ElMessage.error(e.message || t('common.exportFailed'))
  } finally {
    exporting.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="records-page audit-page">
    <el-card>
      <QueryPanel :error="queryError" :retained-filters="queryError ? appliedFilters : ''">
      <el-form :inline="true" class="audits-filters query-filters" @submit.prevent="search">
        <el-form-item :label="field('timeRange')" class="audit-time">
          <QueryDateRange v-model="timeRange" />
        </el-form-item>
        <el-form-item :label="field('operator')">
          <el-input v-model="query.operator" clearable :placeholder="auditText('operatorPlaceholder')" style="width: 148px" @keyup.enter="search" />
        </el-form-item>
        <el-form-item :label="field('action')">
          <el-select v-model="query.action" clearable :placeholder="t('common.all')" style="width: 154px">
            <el-option v-for="action in AUDIT_ACTIONS" :key="action" :label="label('actions', action)" :value="action" />
          </el-select>
        </el-form-item>
        <el-form-item :label="field('result')">
          <el-select v-model="query.result" clearable :placeholder="t('common.all')" style="width: 92px">
            <el-option v-for="result in AUDIT_RESULTS" :key="result" :label="label('results', result)" :value="result" />
          </el-select>
        </el-form-item>
        <el-form-item class="audit-actions">
          <el-button type="primary" @click="search"><UiIcon name="search" :size="16" />{{ t('common.search') }}</el-button>
          <el-button @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
      </QueryPanel>

      <el-table ref="tableRef" :max-height="tableMaxHeight" :data="rows" class="records-table" v-loading="loading" :empty-text="auditText(queryError && !appliedQuery ? 'retryQuery' : 'noRecords')" border scrollbar-always-on :scrollbar-tabindex="0" :default-sort="{ prop: 'operatedAt', order: initialQuery.sortOrder }" @sort-change="changeSort">
        <el-table-column prop="operatedAt" :label="field('time')" width="152" sortable="custom" :sort-orders="['descending', 'ascending']" show-overflow-tooltip>
          <template #default="{ row }">{{ displayTime(row.operatedAt) }}</template>
        </el-table-column>
        <el-table-column prop="operator" :label="field('operator')" min-width="100" show-overflow-tooltip />
        <el-table-column prop="role" :label="field('role')" width="84" show-overflow-tooltip>
          <template #default="{ row }">{{ label('roles', row.role) }}</template>
        </el-table-column>
        <el-table-column prop="action" :label="field('action')" min-width="104" show-overflow-tooltip>
          <template #default="{ row }">{{ label('actions', row.action) }}</template>
        </el-table-column>
        <el-table-column prop="target" :label="field('target')" width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ targetLabel(row) }}</template>
        </el-table-column>
        <el-table-column :label="field('result')" width="86">
          <template #default="{ row }">
            <el-tag :type="resultTagType[row.result] ?? 'info'">{{ label('results', row.result) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="sourceIp" :label="field('sourceIp')" min-width="136" show-overflow-tooltip />
        <el-table-column :label="field('operations')" width="112" fixed="right" align="center">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row)">{{ t('common.detail') }}</el-button>
          </template>
        </el-table-column>
      </el-table>

      <RecordsFooter
        :current-page="appliedQuery?.page || 1"
        :page-size="appliedQuery?.pageSize || initialQuery.pageSize"
        :total="total"
        @update:current-page="changePage"
        @update:page-size="changePageSize"
      >
        <el-tooltip :content="t('common.queryResults.exportScope', { filters: appliedFilters })" :disabled="!appliedQuery"
          :trigger="['hover', 'focus']" :trigger-keys="[]" popper-class="query-export-scope">
          <el-button :loading="exporting" :disabled="!appliedQuery" @click="handleExport">{{ t('common.exportCsv') }}</el-button>
        </el-tooltip>
      </RecordsFooter>

    </el-card>

    <el-dialog v-model="detailVisible" :title="auditText('detailTitle')" width="min(640px, calc(100vw - 24px))">
      <el-descriptions v-if="detail" class="audit-detail" :column="2" border>
        <el-descriptions-item :label="field('time')" :span="2">{{ displayTime(detail.operatedAt) }}</el-descriptions-item>
        <el-descriptions-item :label="field('operator')" :span="2">{{ detailValue(detail.operator) }}</el-descriptions-item>
        <el-descriptions-item :label="field('role')" :span="2">{{ label('roles', detail.role) }}</el-descriptions-item>
        <el-descriptions-item :label="field('action')" :span="2">{{ label('actions', detail.action) }}</el-descriptions-item>
        <el-descriptions-item :label="field('target')" :span="2">{{ targetLabel(detail) }}</el-descriptions-item>
        <el-descriptions-item v-if="detailShowsChanges" :label="field('beforeValue')">{{ changeLabel(detail, 'beforeValue') }}</el-descriptions-item>
        <el-descriptions-item v-if="detailShowsChanges" :label="field('afterValue')">{{ changeLabel(detail, 'afterValue') }}</el-descriptions-item>
        <el-descriptions-item :label="field('result')" :span="2">{{ label('results', detail.result) }}</el-descriptions-item>
        <el-descriptions-item v-if="detail.action === AUDIT_ACTION.LOGIN && detail.result === AUDIT_RESULT.FAILURE" :label="field('failureCategory')" :span="2">{{ detail.failureCategory ? label('failureCategories', detail.failureCategory) : auditText('notRecorded') }}</el-descriptions-item>
        <el-descriptions-item :label="field('sourceIp')" :span="2">{{ detailValue(detail.sourceIp) }}</el-descriptions-item>
        <el-descriptions-item :label="field('sessionId')" :span="2">{{ detailValue(detail.sessionId) }}</el-descriptions-item>
      </el-descriptions>
    </el-dialog>
  </div>
</template>

<style scoped>
.audit-detail :deep(.el-descriptions__content) { overflow-wrap: anywhere; white-space: pre-wrap; }
.audits-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-bottom: 0; }.audits-filters > .el-form-item { margin: 0; min-width: 0; }.audits-filters .audit-time { flex: 0 0 auto; width: 464px; }.audits-filters :deep(.el-form-item__label) { padding-right: 8px; white-space: nowrap; }.audits-filters :deep(.el-form-item__content) { min-width: 0; flex: 1; }.audits-filters :deep(.el-date-editor) { width: 100%; min-width: 0; }
@media (max-width: 767px) {
  .audits-filters .audit-time { flex-basis: auto; width: 100%; }
  .audits-filters > .el-form-item { width: 100%; }
  .audits-filters :deep(.el-form-item__label) { width: 72px; flex: 0 0 72px; }
  .audits-filters .audit-actions { padding-left: 72px; }
  .audits-filters :deep(.el-input), .audits-filters :deep(.el-select) { width: 100% !important; }
}

</style>
