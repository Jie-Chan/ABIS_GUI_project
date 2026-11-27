<script setup>
import { computed, ref, watch, nextTick } from 'vue'
import RequestLogMessages from '@/components/RequestLogMessages.vue'
import RequestLogProcess from '@/components/RequestLogProcess.vue'
import RequestImageComparison from '@/components/RequestImageComparison.vue'
import { LOG_RESULT_TAG_TYPE, PUBLICATION_TYPE } from '@/constants/log'
import { ElMessage } from 'element-plus'
import { t } from '@/locales'
import { apiTypeLabel, logLabel, logText, modalityLabel } from '@/locales/logs.js'
import { copyText } from '@/utils/clipboard'
import { durationMs, formatDuration, requestDuration, formatLogTime, handlingStages, handlingSpan, identificationCandidateCount, isRequestComplete, projectRequest, responseForEvent, requestForAttempt, sortEvents } from '@/utils/log'

const visible = defineModel({ type: Boolean, default: false })
const props = defineProps({ record: { type: Object, default: null }, now: { type: Number, required: true }, loading: Boolean, error: String })
const emit = defineEmits(['retry'])
const summaryRef = ref(null)
const processRef = ref(null)
const selectedAttemptId = ref(null)
const activeTab = ref('process')
const record = computed(() => props.record ? projectRequest(props.record) : null)
const callMode = computed(() => logLabel('modes', record.value?.mode, logText('modes.unknown')))
const duration = computed(() => record.value ? requestDuration(record.value, props.now) : null)
const durationLabel = computed(() => logText(record.value && isRequestComplete(record.value) ? 'duration.total' : 'duration.elapsed'))
const handlingDurations = computed(() => record.value ? handlingStages(record.value).map(stage => ({ ...handlingSpan(stage), attemptId: stage.attemptId, id: stage.instanceId })) : [])
const responses = computed(() => record.value ? sortEvents(handlingStages(record.value).flatMap(stage => stage.events || []).filter(event => event.kind === 'RESPONDED')) : [])
const attempts = computed(() => [...new Set([...(record.value?.stages.find(s => s.key === 'ADAPTER_CALLING')?.events || []).filter(e => e.kind === 'CALL_STARTED').map(e => e.attemptId), ...handlingStages(record.value || {}).map(s => s.attemptId)].filter(Boolean))])
const selectedResponse = computed(() => responses.value.filter(e => e.attemptId === selectedAttemptId.value).at(-1) || null)
const syncSummary = computed(() => record.value?.mode === 'sync' && attempts.value.length <= 1 ? record.value : null)
const requestBody = computed(() => {
  if (!record.value) return null
  return requestForAttempt(record.value, selectedAttemptId.value) ?? syncSummary.value?.requestBody ?? null
})
const responseBody = computed(() => {
  if (selectedResponse.value) return responseForEvent(record.value, selectedResponse.value)
  return responses.value.length === 0 ? syncSummary.value?.responseBody ?? null : null
})
const businessSummary = computed(() => {
  if (!record.value) return ''
  if (needsReview.value) {
    if (exceptionEvent.value?.errorCode === 'ABIS_TIMEOUT') return logText('summary.timeout')
    const description = exceptionInfo.value.historical ? '' : exceptionEvent.value?.description || ''
    return logText('summary.unconfirmed', { description })
  }
  const { api, result, publication, stages } = record.value
  const action = logLabel('summary.actions', api, logText('summary.actions.other'))
  if (result === 'success') {
    if (publication === 'pending') return logText('summary.successPending', { action })
    if (publication === 'published' && attempts.value.length > 1) return logText('summary.successRetried', { action })
    const latest = responses.value.at(-1)
    const body = latest ? responseForEvent(record.value, latest) : responseBody.value
    const count = api === 'identification' ? identificationCandidateCount(body) : null
    return count === null ? logText('summary.success', { action }) : logText('summary.successCandidates', { action, count })
  }
  if (result === 'failure') {
    const key = publication === 'published' ? 'summary.failurePublished' : publication === 'pending' ? 'summary.failurePending' : 'summary.failure'
    return logText(key, { action })
  }
  if (result === 'waiting' && stages.some(stage => stage.retryPending)) return logText('summary.retryPending', { action })
  return logText('summary.withStatus', { action, status: logLabel('results', result, logText('results.unknown')) })
})
const exceptionInfo = computed(() => {
  function collect(stage) { return [...(stage.events || []).map(event => ({ ...event, stage: stage.key })), ...(stage.children || []).flatMap(collect)] }
  const errors = sortEvents((record.value?.stages || []).flatMap(collect).filter(event => event.errorCode))
  const currentStage = record.value?.publication === 'pending' ? 'ADAPTER_RESPONDED'
    : record.value?.result === 'failure' ? 'ABIS_HANDLING'
      : ['waiting', 'unknown'].includes(record.value?.result) ? 'ADAPTER_CALLING' : null
  const current = currentStage ? errors.filter(event => event.stage === currentStage).at(-1) : null
  return { event: current || errors.at(-1) || null, historical: !current }
})
const exceptionEvent = computed(() => exceptionInfo.value.event)
const needsReview = computed(() => record.value?.mode === 'async' && record.value?.result === 'unknown')
async function copyRequestId() {
  try {
    await copyText(record.value.requestId)
    ElMessage.success(logText('detail.idCopied'))
  } catch {
    ElMessage.error(logText('detail.copyFailed'))
  }
}
async function viewException() {
  activeTab.value = 'process'
  if (attempts.value.includes(exceptionEvent.value?.attemptId)) selectedAttemptId.value = exceptionEvent.value.attemptId
  await nextTick()
  if (exceptionEvent.value) await processRef.value?.focusEvent(exceptionEvent.value)
}
watch([visible, () => props.record?.requestId], () => { selectedAttemptId.value = responses.value.at(-1)?.attemptId || attempts.value.at(-1) || null; activeTab.value = 'process' })
watch(attempts, values => { if (!values.includes(selectedAttemptId.value)) selectedAttemptId.value = responses.value.at(-1)?.attemptId || values.at(-1) || null })
function resetScroll() { summaryRef.value?.closest('.el-drawer__body')?.scrollTo(0, 0) }
</script>

<template>
  <el-drawer v-model="visible" :title="logText('detail.title')" size="min(920px, 100%)" class="request-log-drawer detail-drawer" :class="{ 'is-sync-request': record?.mode === 'sync', 'has-messages-tab': activeTab === 'messages' }" @opened="resetScroll">
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon>
      <el-button link type="primary" @click="emit('retry')">{{ t('common.retry') }}</el-button>
    </el-alert>
    <template v-if="record">
      <table ref="summaryRef" class="request-summary" :aria-label="logText('detail.summaryLabel')">
        <colgroup><col class="label-column"><col><col class="label-column"><col></colgroup>
        <tbody>
          <tr>
            <th>{{ logText('columns.requestId') }}</th>
            <td colspan="3">
              <div class="request-id-actions">
                <span class="log-id">{{ record.requestId || '—' }}</span>
                <el-button v-if="record.requestId" link type="primary" @click="copyRequestId">{{ logText('detail.copyId') }}</el-button>
              </div>
            </td>
          </tr>
          <tr>
            <th>{{ logText('columns.result') }}</th>
            <td :colspan="record.mode === 'sync' ? 3 : 1">
              <el-tag :type="LOG_RESULT_TAG_TYPE[record.result] || 'info'">{{ logLabel('results', record.result, logText('results.unknown')) }}</el-tag>
            </td>
            <template v-if="record.mode !== 'sync'">
              <th>{{ logText('columns.publication') }}</th>
              <td><el-tag :type="PUBLICATION_TYPE[record.publication] || 'info'">{{ logLabel('publications', record.publication, '—') }}</el-tag></td>
            </template>
          </tr>
          <tr class="business-summary-row">
            <th>{{ logText('detail.businessResult') }}</th>
            <td colspan="3" data-testid="business-summary">
              {{ businessSummary }}
              <span v-if="exceptionEvent" class="summary-exception" :class="{ historical: exceptionInfo.historical }">
                <code>{{ exceptionEvent.errorCode }}</code>
                <el-button link type="primary" @click="viewException">{{ logText(exceptionInfo.historical ? 'detail.historicalError' : 'detail.showEvent') }}</el-button>
              </span>
              <p v-if="needsReview" class="review-guide">{{ logText('detail.reviewGuide') }}</p>
            </td>
          </tr>
          <tr class="request-context">
            <th>{{ logText('columns.userId') }}</th>
            <td class="log-id">{{ record.userId || '—' }}</td>
            <th>{{ logText('columns.sourceIp') }}</th>
            <td class="log-id">{{ record.sourceIp || '—' }}</td>
          </tr>
          <tr class="request-context">
            <th>{{ logText('columns.modality') }}</th>
            <td>{{ modalityLabel(record.feature ?? record.modality) }}</td>
            <th>{{ logText('columns.apiType') }}</th>
            <td>{{ apiTypeLabel(record.api) }}</td>
          </tr>
          <tr class="request-context">
            <th>{{ logText('columns.receivedAt') }}</th>
            <td>{{ formatLogTime(record.receivedAt) }}</td>
            <th>{{ logText('detail.callMode') }}</th>
            <td>{{ callMode }}</td>
          </tr>
          <tr class="request-context">
            <th>{{ durationLabel }}</th>
            <td :colspan="record.mode === 'sync' ? 3 : 1" data-testid="request-duration">{{ duration.text }}</td>
            <template v-if="record.mode !== 'sync'">
              <th>{{ logText('duration.handling') }}</th>
              <td>
                <div v-for="handling in handlingDurations" :key="handling.id" data-testid="processing-duration">
                  <small v-if="handlingDurations.length > 1">{{ handling.attemptId }} · </small>{{ formatDuration(durationMs(handling.startedAt, handling.endedAt)) }}
                </div>
                <span v-if="!handlingDurations.length">—</span>
              </td>
            </template>
          </tr>
        </tbody>
      </table>
      <div class="request-detail-region" :class="{ 'is-image-tab': activeTab === 'images' }">
        <el-alert v-if="record.collectionDelayed" :title="logText('detail.collectionDelayed')" :description="logText('detail.collectionDelayedDetail')" type="warning" :closable="false" show-icon />
        <div v-if="attempts.length > 1" class="response-choice">
          <label id="response-choice-label">{{ logText('detail.attempt') }}</label>
          <el-select v-model="selectedAttemptId" :aria-label="logText('detail.selectAttempt')" class="response-selector">
            <el-option v-for="attempt in attempts" :key="attempt" :value="attempt" :label="`${attempt} / ${formatLogTime(responses.filter(e => e.attemptId === attempt).at(-1)?.at)}`" />
          </el-select>
        </div>
        <el-tabs v-model="activeTab" class="request-tabs">
          <el-tab-pane :label="logText('detail.process')" name="process">
            <RequestLogProcess
              ref="processRef"
              :record="record"
              :received-at="props.record?.receivedAt ?? record.receivedAt"
              :response-body="responseBody"
              :business-summary="businessSummary"
              :now="now"
              :visible="visible"
            />
          </el-tab-pane>
          <el-tab-pane :label="logText('detail.messages')" name="messages" lazy>
            <RequestLogMessages v-if="visible" :key="record.requestId" :request-body="requestBody" :response-body="responseBody" :selected-response="selectedResponse" :response-count="responses.length" />
          </el-tab-pane>
          <el-tab-pane v-if="record.api === 'identification'" :label="logText('detail.images')" name="images" lazy>
            <RequestImageComparison v-if="visible" :key="record.requestId" :active="activeTab === 'images'" :record="record" :response-body="responseBody" />
          </el-tab-pane>
        </el-tabs>
      </div>
    </template>
    <el-skeleton v-else-if="loading" :rows="5" animated />
  </el-drawer>
</template>

<style scoped>
:global(.request-log-drawer .el-drawer__header) { padding-block: 16px 12px; border-bottom: 1px solid var(--abis-border); }
:global(.request-log-drawer .el-drawer__title) { font-size: 18px; font-weight: 600; }
.is-sync-request .request-summary th,.is-sync-request .request-summary td { padding-top: 4px; padding-bottom: 4px; }.is-sync-request .request-tabs :deep(.el-tabs__content) { padding: 10px 16px; }
:global(.request-log-drawer .el-drawer__body) { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
.request-summary, .request-tabs :deep(.el-tabs__header), .response-choice, .request-detail-region > .el-alert { flex-shrink: 0; }
.log-id { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; overflow-wrap: anywhere; }
.request-summary { width: 100%; table-layout: fixed; border-collapse: collapse; margin: 0 0 12px; font-size: 13px; }
.label-column { width: 146px; }.request-summary th,.request-summary td { padding: 9px 12px; border: 1px solid var(--abis-border); text-align: left; line-height: 1.7; overflow-wrap: anywhere; }.request-summary th { background: #f7f9fc; color: #5b6b82; font-weight: 500; }
.request-context th,.request-context td { padding-block: 5px; }
.business-summary-row td { background: #f9fbfd; }
.request-detail-region { display: flex; flex-direction: column; min-height: 0; border: 1px solid var(--abis-border); border-radius: 6px; overflow: hidden; }
.request-detail-region > .el-alert { margin: 16px; width: calc(100% - 32px); }
.request-detail-region > .response-choice { padding: 12px 16px 0; }.request-detail-region > .request-process { padding: 16px; }
.request-tabs :deep(.el-tabs__header) { margin: 0; padding: 0 16px; background: #f7f9fc; }.request-tabs :deep(.el-tabs__content) { min-height: 0; padding: 16px; overflow-y: auto; overscroll-behavior-y: contain; }
.summary-exception { display: inline-flex; align-items: center; gap: 8px; margin-left: 12px; font-size: 13px; color: var(--el-color-warning); }
.summary-exception.historical { color: var(--abis-muted); }
.request-id-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 16px; }
.request-id-actions .el-button { min-height: 22px; font-size: 12px; }
.review-guide { margin: 4px 0 0; color: var(--abis-muted); font-size: 13px; }
.response-choice { margin-bottom: 16px; }.response-choice label { display: block; margin-bottom: 8px; color: var(--abis-muted); font-size: 12px; }.response-selector { width: 100%; }
.request-tabs { display: flex; flex-direction: column; min-width: 0; min-height: 0; }.request-tabs :deep(.el-tabs__item) { font-size: 14px; }
@media(max-height:600px) {
  .request-summary th,.request-summary td { padding-top: 4px; padding-bottom: 4px; }
}
@media(max-width:600px) {
  :global(.request-log-drawer .el-drawer__body) { overflow-y: auto; }
  .request-detail-region { flex-shrink: 0; }
  .request-summary colgroup { display: none; }.request-summary tr { display: grid; grid-template-columns: 100px minmax(0,1fr); }.request-summary th,.request-summary td { padding: 8px; }.request-summary th { grid-column: 1; }.request-summary td { grid-column: 2; }
}
</style>

<style scoped>
.has-messages-tab .request-tabs :deep(.el-tabs__content) { overflow: hidden; }
@media (min-width:601px) and (min-height:701px) {
  .has-messages-tab .request-detail-region, .has-messages-tab .request-tabs { flex: 1; }
  .has-messages-tab .request-tabs :deep(.el-tabs__content),
  .has-messages-tab .request-tabs :deep(#pane-messages) { display: flex; flex: 1; flex-direction: column; min-height: 0; }
}
@media (max-height:700px) {
  :global(.request-log-drawer.has-messages-tab .el-drawer__body) { overflow-y: auto; }
  .has-messages-tab .request-detail-region { flex-shrink: 0; }
}
@media(min-width:601px) {
 .is-image-tab,.is-image-tab .request-tabs { flex: 1; }
 .is-image-tab .request-tabs :deep(.el-tabs__content) { flex: 1; padding: 12px 16px; }
 .is-image-tab .request-tabs :deep(#pane-images) { height: 100%; min-height: 0; }
}
@media(min-width:601px) and (max-height:820px) {
 .request-summary th,.request-summary td { padding-top: 5px; padding-bottom: 5px; line-height: 1.6; }
}
</style>
