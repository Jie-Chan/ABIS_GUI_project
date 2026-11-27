<script setup>
import { computed } from 'vue'
import { LOG_RESULT_TAG_TYPE } from '@/constants/log'
import { locale } from '@/locales'
import { apiTypeLabel, logLabel, logText, modalityLabel } from '@/locales/logs.js'
import { durationMs, formatDuration, formatEventTime, formatLogTime, identificationCandidateCount, processingSpans } from '@/utils/log'
import { readRequestLogLoki } from '@/utils/requestLogLoki'

const props = defineProps({
  record: { type: Object, required: true },
  receivedAt: String,
  responseBody: { default: null },
  failureDescription: String,
  now: { type: Number, required: true },
})

const received = computed(() => props.receivedAt || props.record.receivedAt)
const loki = computed(() => readRequestLogLoki({ ...props.record, receivedAt: received.value }))
const responded = computed(() => props.record.responseSentAt)
const hasReceived = computed(() => Number.isFinite(Date.parse(received.value)))
const hasResponded = computed(() => Number.isFinite(Date.parse(responded.value)))
const responseStatus = computed(() => {
  if (hasResponded.value) return 'respondedStatus'
  return loki.value.httpStatus === null ? 'responseMissing' : 'responseTimeMissing'
})
const requestMetadata = computed(() => {
  const { api, feature, modality, applicantId, userId } = props.record
  const id = Object.hasOwn(props.record, 'applicantId') ? applicantId : userId
  const hasId = typeof id === 'string' ? Boolean(id.trim()) : Number.isSafeInteger(id)
  return [
    (feature || modality) && { key: 'modality', value: modalityLabel(feature || modality) },
    api && { key: 'apiType', value: apiTypeLabel(api) },
    hasId && { key: 'userId', value: id },
  ].filter(Boolean)
})
const businessResult = computed(() => props.record.result || (loki.value.businessSucceeded ? 'success' : null))
const hasBusinessResult = computed(() => ['success', 'failure'].includes(businessResult.value))
const isIdentification = computed(() => props.record.api === 'identification')
const businessTiming = computed(() => {
  const fromLogs = {
    startedAt: loki.value.businessStartedAt,
    endedAt: loki.value.businessEndedAt,
    duration: loki.value.businessDurationMs,
  }
  const spans = processingSpans(props.record.stages[0] ?? {})
  if (spans.length !== 1) return fromLogs
  const start = spans[0].start?.at
  const end = spans[0].end?.at
  const startedAt = Number.isFinite(Date.parse(start)) ? start : null
  const endedAt = Number.isFinite(Date.parse(end)) ? end : null
  const duration = durationMs(startedAt, endedAt)
  if (duration !== null || (fromLogs.duration === null && Boolean(startedAt) !== Boolean(endedAt))) {
    return { startedAt, endedAt, duration }
  }
  return fromLogs
})
const canExpectEndTime = computed(() => businessResult.value !== 'running' || hasResponded.value || loki.value.httpStatus !== null)
const businessGap = computed(() => {
  const { startedAt, endedAt } = businessTiming.value
  if (!startedAt && !endedAt) {
    return hasBusinessResult.value || hasResponded.value || loki.value.httpStatus !== null
      ? 'processingTimesMissing'
      : 'businessStartMissing'
  }
  if (!startedAt) return 'startMissing'
  if (!endedAt && canExpectEndTime.value) return 'endMissing'
  return null
})
const extractionStep = computed(() => {
  if (!isIdentification.value) return null
  const { featureExtractionStartedAt: startedAt, featureExtractionEndedAt: endedAt, featureExtractionDurationMs: duration } = loki.value
  if (!startedAt && !endedAt) return null
  const gap = !startedAt ? 'startMissing' : !endedAt && canExpectEndTime.value ? 'endMissing' : null
  return { key: 'featureExtraction', startedAt, endedAt, duration, gap }
})
const steps = computed(() => {
  const { startedAt, endedAt, duration } = businessTiming.value
  if (!isIdentification.value) return startedAt || endedAt ? [{ startedAt, endedAt, gap: businessGap.value }] : []
  if (!extractionStep.value && !startedAt && !endedAt) return []
  const business = { key: 'identification', startedAt, endedAt, duration, gap: businessGap.value }
  return extractionStep.value ? [extractionStep.value, business] : [business]
})
const standaloneGap = computed(() => steps.value.length ? null : businessGap.value)
const processingStartedAt = computed(() => steps.value.find(step => step.startedAt)?.startedAt)
const inlineDuration = computed(() => isIdentification.value ? null : businessTiming.value.duration)
const elapsed = computed(() => {
  if (businessResult.value !== 'running' || hasResponded.value || loki.value.httpStatus !== null || businessTiming.value.endedAt) return null
  const value = props.now - Date.parse(processingStartedAt.value)
  return Number.isFinite(value) && value >= 0 ? value : null
})
const failureCode = computed(() => {
  if (businessResult.value !== 'failure') return null
  const { responseBody, record } = props
  const codes = [responseBody?.code, responseBody?.error_code, responseBody?.errorCode, record.errorCode]
  return codes.find(code => (typeof code === 'number' || typeof code === 'string')
    && !['', '0', '200', 'SUCCESS'].includes(String(code).trim())) ?? null
})
const lastConfirmed = computed(() => {
  if (loki.value.httpStatus !== null) return logText('syncTimeline.abisRespondedStatus')
  if (hasBusinessResult.value || businessResult.value === 'running') {
    return `${logText('events.processing')} · ${logLabel('results', businessResult.value)}`
  }
  if (businessTiming.value.endedAt) return logText('syncTimeline.stepEnded')
  if (businessTiming.value.startedAt) return logText('syncTimeline.stepStarted')
  if (extractionStep.value) {
    const event = extractionStep.value.endedAt ? 'stepEnded' : 'stepStarted'
    return `${logText('syncTimeline.featureExtraction')} · ${logText(`syncTimeline.${event}`)}`
  }
  return hasReceived.value ? logText('syncTimeline.receivedStatus') : ''
})
const action = computed(() => logLabel('summary.actions', props.record.api, logText('summary.actions.other')))
const successOutcome = computed(() => logText(props.record.api === 'enrollment' ? 'summary.success' : 'syncTimeline.actionCompleted', { action: action.value }))
const progressSummary = computed(() => {
  if (!hasResponded.value) {
    const step = lastConfirmed.value
    return step ? logText('syncTimeline.lastConfirmed', { step }) : ''
  }
  if (businessResult.value === 'failure') return ''
  const outcome = businessResult.value === 'success' ? successOutcome.value : logText('syncTimeline.outcomeUnconfirmed')
  return `${logText('syncTimeline.responseSent')} · ${outcome}`
})
const timeFields = [
  { key: 'startedAt', label: 'stepStarted', gap: 'startMissing' },
  { key: 'endedAt', label: 'stepEnded', gap: 'endMissing' },
]
const outcomeFields = computed(() => {
  if (businessResult.value === 'failure') {
    return [
      props.failureDescription && { label: 'events.failureReason', value: props.failureDescription },
      failureCode.value !== null && { label: 'syncTimeline.businessCode', value: failureCode.value, monospace: true },
    ].filter(Boolean)
  }
  if (businessResult.value !== 'success') return []
  const { api, feature } = props.record
  const { responseBody } = props
  if (isIdentification.value) {
    const count = identificationCandidateCount(responseBody)
    if (count !== null) return [{ label: 'syncTimeline.candidateCount', value: logText('syncTimeline.candidates', { count }) }]
  }
  if (api === 'delete') {
    const count = responseBody?.details?.deleted
    if (Number.isSafeInteger(count) && count >= 0) {
      const key = feature === 'face' ? 'deletedFace' : feature === 'finger' ? 'deletedFinger' : 'deletedRecords'
      return [{ label: 'syncTimeline.deletedCount', value: logText(`syncTimeline.${key}`, { count }) }]
    }
  }
  if (api === 'comparison' || api === 'verification') {
    const score = api === 'comparison' ? responseBody?.score : responseBody?.result?.score
    if (Number.isFinite(score)) return [{ label: 'syncTimeline.similarity', value: score }]
  }
  return []
})
const durationFormat = computed(() => new Intl.NumberFormat(locale.value, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}))

function preciseDuration(value) {
  return value < 1000 && !Number.isInteger(value) ? `${durationFormat.value.format(value)} ms` : formatDuration(value)
}

</script>

<template>
  <div
    v-if="progressSummary"
    class="sync-log-progress"
    :class="{ 'sync-log-progress--success': hasResponded && businessResult === 'success' }"
  >
    {{ progressSummary }}
  </div>
  <ol class="sync-log-timeline">
    <li class="sync-log-node" data-handling-item="received" :data-tone="hasReceived ? 'confirmed' : 'unrecorded'">
      <time :datetime="received" :title="formatLogTime(received)" class="sync-log-time">{{ formatEventTime(received) }}</time>
      <span class="sync-log-marker" aria-hidden="true" />
      <div class="sync-log-content">
        <div class="sync-log-heading">
          <h4 class="sync-log-label">{{ logText('events.received') }}</h4>
          <el-tag size="small" :type="hasReceived ? 'primary' : 'info'">
            {{ logText(hasReceived ? 'syncTimeline.receivedStatus' : 'syncTimeline.unrecordedStatus') }}
          </el-tag>
        </div>
        <dl v-if="requestMetadata.length" class="sync-log-receipt sync-log-fields">
          <div v-for="field in requestMetadata" :key="field.key" class="sync-log-field">
            <dt>{{ logText(`columns.${field.key}`) }}</dt>
            <dd :class="{ 'sync-log-field--mono': field.key === 'userId' }">{{ field.value }}</dd>
          </div>
        </dl>
      </div>
    </li>
    <li class="sync-log-node" data-handling-item="processing" :data-tone="businessResult">
      <time :datetime="processingStartedAt" :title="formatLogTime(processingStartedAt)" class="sync-log-time">{{ formatEventTime(processingStartedAt) }}</time>
      <span class="sync-log-marker" aria-hidden="true" />
      <div class="sync-log-content">
        <div class="sync-log-heading">
          <h4 class="sync-log-label">{{ logText('events.processing') }}</h4>
          <el-tag size="small" :type="LOG_RESULT_TAG_TYPE[businessResult] || 'info'">
            {{ logLabel('results', businessResult, logText('syncTimeline.unrecordedStatus')) }}
          </el-tag>
          <span v-if="inlineDuration !== null" class="sync-log-metric">{{ logText('syncTimeline.businessDuration', { duration: preciseDuration(inlineDuration) }) }}</span>
          <span v-else-if="elapsed !== null" class="sync-log-metric">{{ logText('syncTimeline.elapsed', { duration: formatDuration(elapsed) }) }}</span>
        </div>
        <div v-if="businessResult === 'success' || outcomeFields.length" class="sync-log-outcome">
          <span v-if="businessResult === 'success'" class="sync-log-outcome-summary">{{ successOutcome }}</span>
          <dl v-if="outcomeFields.length" class="sync-log-fields">
            <div v-for="field in outcomeFields" :key="field.label" class="sync-log-field">
              <dt>{{ logText(field.label) }}</dt>
              <dd :class="{ 'sync-log-field--mono': field.monospace }">{{ field.value }}</dd>
            </div>
          </dl>
        </div>
        <div v-for="step in steps" :key="step.key || 'business'" class="sync-log-step" :class="{ 'sync-log-step--named': step.key }">
          <div v-if="step.key" class="sync-log-step-heading">
            <strong>{{ logText(`syncTimeline.${step.key}`) }}</strong>
            <span v-if="step.duration !== null" class="sync-log-metric">{{ logText('syncTimeline.stepDuration', { duration: preciseDuration(step.duration) }) }}</span>
          </div>
          <div class="sync-log-step-times">
            <template v-for="field in timeFields" :key="field.key">
              <div v-if="step[field.key]" class="sync-log-step-event">
                <span>{{ logText(`syncTimeline.${field.label}`) }}</span>
                <time :datetime="step[field.key]" :title="formatLogTime(step[field.key])" class="sync-log-time">{{ formatEventTime(step[field.key]) }}</time>
              </div>
              <span v-else-if="step.gap === field.gap" class="sync-log-gap">{{ logText(`syncTimeline.${field.gap}`) }}</span>
            </template>
          </div>
          <div v-if="step.gap && !step.startedAt && !step.endedAt" class="sync-log-gap">{{ logText(`syncTimeline.${step.gap}`) }}</div>
        </div>
        <div v-if="standaloneGap" class="sync-log-step sync-log-gap">{{ logText(`syncTimeline.${standaloneGap}`) }}</div>
      </div>
    </li>
    <li class="sync-log-node" data-handling-item="responded" :data-tone="hasResponded ? 'confirmed' : loki.httpStatus !== null ? 'observed' : 'unrecorded'">
      <time :datetime="responded" :title="formatLogTime(responded)" class="sync-log-time">{{ formatEventTime(responded) }}</time>
      <span class="sync-log-marker" aria-hidden="true" />
      <div class="sync-log-content">
        <div class="sync-log-heading">
          <h4 class="sync-log-label">{{ logText('events.responded') }}</h4>
          <el-tag size="small" :type="hasResponded ? 'primary' : 'info'">
            {{ logText(`syncTimeline.${responseStatus}`) }}
          </el-tag>
        </div>
        <dl v-if="loki.httpStatus !== null" class="sync-log-http-status sync-log-fields">
          <div class="sync-log-field">
            <dt>{{ logText('syncTimeline.httpStatus') }}</dt>
            <dd class="sync-log-field--mono">{{ loki.httpStatus }}</dd>
          </div>
        </dl>
      </div>
    </li>
  </ol>
</template>

<style scoped>
.sync-log-progress {
  margin: 0 0 10px;
  padding: 4px 8px;
  border-inline-start: 2px solid #c9d6e7;
  border-radius: 3px;
  background: #f7f9fc;
  color: var(--abis-muted);
  font-size: 12px;
  line-height: 20px;
}
.sync-log-progress--success {
  border-inline-start-color: var(--el-color-success);
  background: var(--el-color-success-light-9);
  color: var(--el-color-success);
}
.sync-log-timeline {
  --clock-width: 91px;
  --marker-column-width: 14px;
  --column-gap: 8px;
  margin: 0;
  padding: 2px 0 0;
  list-style: none;
}
.sync-log-node {
  display: grid;
  grid-template-columns: var(--clock-width) var(--marker-column-width) minmax(0, 1fr);
  column-gap: var(--column-gap);
  position: relative;
  padding-bottom: 14px;
  color: var(--el-text-color-primary);
  font-size: 13px;
  line-height: 22px;
}
.sync-log-node:last-child { padding-bottom: 0; }
.sync-log-marker {
  box-sizing: border-box;
  width: 9px;
  height: 9px;
  margin: 7px auto 0;
  border: 2px solid #8497af;
  border-radius: 50%;
  background: #fff;
  z-index: 1;
}
.sync-log-node[data-tone="confirmed"] .sync-log-marker { border-color: var(--el-color-primary); background: var(--el-color-primary); }
.sync-log-node[data-tone="success"] .sync-log-marker { border-color: #397354; background: #397354; }
.sync-log-node[data-tone="failure"] .sync-log-marker { border-color: var(--el-color-danger); background: var(--el-color-danger); }
.sync-log-node:is([data-tone="running"], [data-tone="observed"]) .sync-log-marker { border-color: var(--el-color-primary); background: #eaf0ff; }
.sync-log-node:not(:last-child)::before {
  content: '';
  position: absolute;
  inset: 11px auto -11px calc(var(--clock-width) + var(--column-gap) + (var(--marker-column-width) - 1px) / 2);
  width: 1px;
  background: #ccd7e5;
}
.sync-log-heading { display: flex; min-width: 0; flex-wrap: wrap; align-items: center; gap: 3px 8px; min-height: 22px; }
.sync-log-heading .sync-log-label { margin: 0; font-size: 14px; font-weight: 600; }
.sync-log-content { min-width: 0; }
.sync-log-fields { display: flex; flex-wrap: wrap; gap: 2px 20px; margin: 0; line-height: 18px; }
.sync-log-receipt, .sync-log-http-status { margin-top: 2px; }
.sync-log-field { display: flex; align-items: baseline; gap: 5px; min-width: 0; max-width: 100%; }
.sync-log-field dt { flex-shrink: 0; color: var(--abis-muted); font-size: 12px; }
.sync-log-field dd { min-width: 0; margin: 0; color: var(--el-text-color-primary); font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
.sync-log-field--mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-variant-numeric: tabular-nums; }
.sync-log-outcome { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 20px; margin-top: 2px; line-height: 18px; }
.sync-log-outcome-summary { color: var(--el-text-color-primary); font-size: 13px; font-weight: 500; }
.sync-log-node[data-tone="failure"] .sync-log-outcome .sync-log-field dd { font-weight: 400; }
.sync-log-gap { color: var(--abis-muted); }
.sync-log-time, .sync-log-metric { color: var(--abis-muted); font-variant-numeric: tabular-nums; }
.sync-log-time { white-space: nowrap; font: 12px/22px ui-monospace, SFMono-Regular, Consolas, monospace; }
.sync-log-node > .sync-log-time { text-align: end; }
.sync-log-metric { min-width: 0; overflow-wrap: anywhere; font-size: 12px; }
.sync-log-step { margin-top: 5px; }
.sync-log-step--named {
  padding: 4px 10px;
  border: 1px solid var(--abis-border);
  border-radius: 5px;
  background: #f7f9fc;
}
.sync-log-step-heading { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 10px; }
.sync-log-step-heading strong { font-weight: 600; }
.sync-log-step-times { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 20px; }
.sync-log-step-event {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 8px;
  color: var(--el-text-color-regular);
}
.sync-log-step-event, .sync-log-gap {
  font-size: 12px;
  line-height: 20px;
}
.sync-log-step-event .sync-log-time { line-height: inherit; }
</style>
