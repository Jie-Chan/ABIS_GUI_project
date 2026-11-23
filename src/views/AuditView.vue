<script setup>
import { useRecordsTable } from '@/composables/useRecordsTable'
import QueryPanel from '@/components/QueryPanel.vue'
import RecordsFooter from '@/components/RecordsFooter.vue'
import { computed, ref, onMounted, watch, nextTick } from 'vue'
import QueryDateRange from '@/components/QueryDateRange.vue'
import { useAppliedQuery } from '@/composables/useAppliedQuery'
import { useNavigationStore } from '@/stores/navigation'
import { ElMessage } from 'element-plus'
import api from '@/api'
import {
  downloadBlob,
  timestampedName,
  EXPORT_STARTED_MESSAGE,
  EXPORT_FAILED_MESSAGE,
} from '@/utils/csv'
import { AUDIT_ACTION, AUDIT_ACTIONS } from '@/constants/audit'
import { consoleDisplayConfig } from '@/utils/consoleDisplay'
import { createDisplayDateTimeFormatter } from '@/utils/datetime'
import { t } from '@/locales'

const exporting = ref(false)
const navigation = useNavigationStore()
const auditListConfig = consoleDisplayConfig.lists.audits
const formatAuditTime = createDisplayDateTimeFormatter(undefined, { preserveSourceTime: true })
const displayTime = value => formatAuditTime(value, auditListConfig.dateTimeFormat)
const initialQuery = {
  page: 1, pageSize: navigation.getPageSize('audits', auditListConfig.defaultPageSize),
  operator: '', action: '', result: '', ...auditListConfig.defaultSort,
}
const { query, appliedQuery, timeRange, rows, total, loading, error, load, search, resetQuery: resetAppliedQuery, changePage, changePageSize } = useAppliedQuery({
  initialQuery, fetchPage: params => api.listAudits(params), failureMessage: '查询审计记录失败',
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
const detailShowsChanges = computed(() => [
  AUDIT_ACTION.UPDATE_THRESHOLD,
  AUDIT_ACTION.CREATE_ACCOUNT,
  AUDIT_ACTION.DISABLE_ACCOUNT,
].includes(detail.value?.action))

function detailValue(value) {
  return value === undefined || value === null || value === '' ? '—' : value
}

const resultTagType = { 成功: 'success', 失败: 'danger' }

function openDetail(row) {
  detail.value = row
  detailVisible.value = true
}

async function handleExport() {
  exporting.value = true
  try {
    const blob = await api.exportAudits({ ...appliedQuery.value })
    downloadBlob(blob, timestampedName('abis_audit'))
    ElMessage.success(EXPORT_STARTED_MESSAGE)
  } catch (e) {
    ElMessage.error(e.message || EXPORT_FAILED_MESSAGE)
  } finally {
    exporting.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="records-page audit-page">
    <el-card>
      <QueryPanel>
      <el-alert
        v-if="error"
        :title="error"
        type="error"
        :closable="false"
        style="margin-bottom: 12px"
      />

      <el-form :inline="true" class="audits-filters query-filters" @submit.prevent="search">
        <el-form-item label="时间范围" class="audit-time">
          <QueryDateRange v-model="timeRange" />
        </el-form-item>
        <el-form-item label="操作人">
          <el-input v-model="query.operator" clearable placeholder="输入完整账号" style="width: 140px" @keyup.enter="search" />
        </el-form-item>
        <el-form-item label="操作类型">
          <el-select v-model="query.action" clearable placeholder="全部" style="width: 130px">
            <el-option v-for="a in AUDIT_ACTIONS" :key="a" :label="a" :value="a" />
          </el-select>
        </el-form-item>
        <el-form-item label="结果">
          <el-select v-model="query.result" clearable placeholder="全部" style="width: 80px">
            <el-option label="成功" value="成功" />
            <el-option label="失败" value="失败" />
          </el-select>
        </el-form-item>
        <el-form-item class="audit-actions">
          <el-button type="primary" @click="search">查询</el-button>
          <el-button @click="resetQuery">重置</el-button>
        </el-form-item>
      </el-form>
      </QueryPanel>

      <el-table ref="tableRef" :max-height="tableMaxHeight" :data="rows" class="records-table" v-loading="loading" :empty-text="error ? '查询失败，请重试' : '暂无匹配记录'" border scrollbar-always-on :scrollbar-tabindex="0" :default-sort="{ prop: 'operatedAt', order: initialQuery.sortOrder }" @sort-change="changeSort">
        <el-table-column prop="operatedAt" label="时间" width="152" sortable="custom" :sort-orders="['descending', 'ascending']" show-overflow-tooltip>
          <template #default="{ row }">{{ displayTime(row.operatedAt) }}</template>
        </el-table-column>
        <el-table-column prop="operator" label="操作人" min-width="100" show-overflow-tooltip />
        <el-table-column prop="roleLabel" label="角色" width="76" show-overflow-tooltip />
        <el-table-column prop="action" label="操作类型" min-width="104" show-overflow-tooltip />
        <el-table-column prop="target" label="操作对象" width="180" show-overflow-tooltip />
        <el-table-column label="结果" width="72">
          <template #default="{ row }">
            <el-tag :type="resultTagType[row.result]">{{ row.result }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="sourceIp" label="来源 IP" min-width="136" show-overflow-tooltip />
        <el-table-column label="操作" width="88" fixed="right" align="center">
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
        <el-button :loading="exporting" :disabled="!appliedQuery" @click="handleExport">导出 CSV</el-button>
      </RecordsFooter>

    </el-card>

    <el-dialog v-model="detailVisible" title="审计记录详情" width="640px">
      <el-descriptions v-if="detail" class="audit-detail" :column="2" border>
        <el-descriptions-item label="时间" :span="2">{{ displayTime(detail.operatedAt) }}</el-descriptions-item>
        <el-descriptions-item label="操作人" :span="2">{{ detailValue(detail.operator) }}</el-descriptions-item>
        <el-descriptions-item label="角色" :span="2">{{ detailValue(detail.roleLabel) }}</el-descriptions-item>
        <el-descriptions-item label="操作类型" :span="2">{{ detailValue(detail.action) }}</el-descriptions-item>
        <el-descriptions-item label="操作对象" :span="2">{{ detailValue(detail.target) }}</el-descriptions-item>
        <el-descriptions-item v-if="detailShowsChanges" label="变更前值">{{ detailValue(detail.beforeValue) }}</el-descriptions-item>
        <el-descriptions-item v-if="detailShowsChanges" label="变更后值">{{ detailValue(detail.afterValue) }}</el-descriptions-item>
        <el-descriptions-item label="结果" :span="2">{{ detailValue(detail.result) }}</el-descriptions-item>
        <el-descriptions-item v-if="detail.action === AUDIT_ACTION.LOGIN && detail.result === '失败'" label="失败类别" :span="2">{{ detail.failureCategory || '未记录' }}</el-descriptions-item>
        <el-descriptions-item label="来源 IP" :span="2">{{ detailValue(detail.sourceIp) }}</el-descriptions-item>
        <el-descriptions-item label="会话 ID" :span="2">{{ detailValue(detail.sessionId) }}</el-descriptions-item>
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
