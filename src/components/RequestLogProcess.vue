<script setup>
import RequestLogStage from '@/components/RequestLogStage.vue'
import SyncRequestLogTimeline from '@/components/SyncRequestLogTimeline.vue'
import { computed, ref, nextTick, watch } from 'vue'
import { locale } from '@/locales'
import { logText, modalityLabel } from '@/locales/logs.js'
import { sortEvents } from '@/utils/log'
import { loadRequestLogMessages, requestLogFailureDescription } from '@/utils/requestLogMessages'
const props = defineProps({
  record: { type: Object, required: true },
  receivedAt: String,
  responseBody: { default: null },
  businessSummary: { type: String, required: true },
  now: { type: Number, required: true },
  visible: Boolean,
})
const root = ref(null)
const focusedEvent = ref(null)
const requestSummary = computed(() => {
  const { mode, stages } = props.record
  return mode === 'sync' && stages.length <= 1 ? props.record : null
})
const compactStage = computed(() => {
  const { mode, stages, lokiLogs, requestId, result } = props.record
  if (mode !== 'sync' || stages.length > 1) return null
  const [stage] = stages
  if (!stage) {
    const statuses = { success: 'SUCCESS', failure: 'FAILED', waiting: 'WAITING', running: 'RUNNING' }
    return { key: 'ABIS_HANDLING', instanceId: requestId, attemptId: requestId, status: statuses[result] ?? 'UNKNOWN' }
  }
  if (stage.key !== 'ABIS_HANDLING' || stage.applicable === false || stage.children?.length) return null
  const showTimeline = !stage.events?.length || (Array.isArray(lokiLogs) && !stage.events.some(event => event.errorCode))
  return showTimeline ? stage : null
})
const timelineStages = computed(() => compactStage.value ? [compactStage.value] : props.record.stages)
const failedRequest = computed(() => requestSummary.value?.result === 'failure')
const response = computed(() => props.responseBody ?? (failedRequest.value ? requestSummary.value.responseBody : null))
const failureDescription = computed(() => {
  if (!failedRequest.value) return ''
  const description = requestLogFailureDescription(response.value, locale.value)
  if (!description) return ''
  const { feature, modality } = props.record
  const type = modalityLabel(feature ?? modality)
  if (description.source !== 'system' || type === '—') return description.text
  return `${logText('syncTimeline.serviceCall', { modality: type })} · ${description.text}`
})
const failureSummary = computed(() => {
  if (!failedRequest.value) return ''
  const reason = failureDescription.value || sortEvents(timelineStages.value[0]?.events ?? [])
    .findLast(event => event.kind === 'PROCESSING_ENDED' && event.status === 'FAILED' && event.description)?.description
  return reason ? `${props.businessSummary} · ${reason}` : props.businessSummary
})
watch(failedRequest, failed => { if (failed) void loadRequestLogMessages() }, { immediate: true })
watch([() => props.visible, () => props.record.requestId], () => { focusedEvent.value = null })
async function focusEvent(event) {
  focusedEvent.value = { id: event.id, nonce: Date.now() }
  await nextTick()
  await nextTick()
  const target = root.value?.querySelector(`[data-event-id="${CSS.escape(event.id)}"], [data-event-start-id="${CSS.escape(event.id)}"]`)
  if (!target) return
  const scroll = root.value?.closest('.el-tabs__content')
  if (!scroll || scroll.scrollHeight <= scroll.clientHeight) {
    target.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    return
  }
  scroll.scrollTo({ top: scroll.scrollTop + target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 12, behavior: 'smooth' })
}
defineExpose({ focusEvent })
</script>
<template>
  <div ref="root" class="request-process" :class="{ 'sync-process': record.mode === 'sync' }">
    <section :aria-label="logText('events.timeline')" class="request-stages">
      <div class="stage-timeline" :class="{ 'stage-timeline--async': record.mode === 'async' }">
        <div v-for="stage in timelineStages" :key="`${record.requestId}-${visible}-${stage.instanceId}`" class="timeline-step">
          <RequestLogStage :stage="stage" :request-id="record.requestId || ''" :default-expanded="true" :caller="record.caller" :focused-event="focusedEvent" :request-summary="requestSummary" :failure-description="compactStage ? '' : failureDescription">
            <template v-if="failureSummary && stage.key === 'ABIS_HANDLING'" #summary>
              <div class="request-failure-summary">{{ failureSummary }}</div>
            </template>
            <template v-if="compactStage" #events>
              <SyncRequestLogTimeline
                :record="record"
                :received-at="receivedAt"
                :response-body="response"
                :failure-description="failureDescription"
                :now="now"
              />
            </template>
          </RequestLogStage>
        </div>
      </div>
    </section>
  </div>
</template>
<style scoped>
.stage-timeline { display: grid; gap: 10px; }
.stage-timeline--async { padding-inline-start: 22px; }
.stage-timeline--async .timeline-step { position: relative; min-width: 0; }
.stage-timeline--async .timeline-step::before { content: ""; position: absolute; inset: 20px auto -30px -16px; border-left: 1px solid #bdcde2; }
.stage-timeline--async .timeline-step:last-child::before { display: none; }
.stage-timeline--async .timeline-step::after { content: ""; position: absolute; left: -20px; top: 16px; width: 9px; height: 9px; border: 2px solid #7595bd; border-radius: 50%; background: #fff; }
.sync-process :deep(.timeline-step > [data-stage="ABIS_HANDLING"]) { border: 0; border-radius: 0; }
.sync-process :deep(.timeline-step > [data-stage="ABIS_HANDLING"] > .stage-toggle) {
  border-bottom: 1px solid var(--abis-border);
  border-radius: 0;
  background: #f7f9fc;
}
.sync-process :deep(.timeline-step > [data-stage="ABIS_HANDLING"] > button.stage-toggle:hover) { background: #eef3fb; }
.sync-process :deep(.timeline-step > [data-stage="ABIS_HANDLING"] > .stage-events) { border-top: 0; }
.request-failure-summary {
  margin: 0 0 10px;
  padding: 4px 8px;
  border-inline-start: 2px solid var(--el-color-danger);
  border-radius: 3px;
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
  font-size: 12px;
  line-height: 20px;
  overflow-wrap: anywhere;
}
.sync-process :deep(.stage-events) { padding-block: 10px; }
.sync-process :deep(.stage-metadata) { margin-bottom: 8px; }
.sync-process :deep(.event-entry) { padding-bottom: 10px; }
.sync-process :deep(h4) { margin-bottom: 4px; }
.sync-process :deep(.event-heading) { margin-bottom: 2px; }
.sync-process :deep(p) { margin-top: 2px; line-height: 1.5; }
</style>
