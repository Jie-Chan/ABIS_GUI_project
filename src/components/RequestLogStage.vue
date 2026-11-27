<script setup>
import { computed, ref, watch } from 'vue'
import UiIcon from '@/components/UiIcon.vue'
import { STAGE_STATUS_TYPE } from '@/constants/log'
import { apiTypeLabel, logLabel, logText } from '@/locales/logs.js'
import { durationMs, formatDuration, formatLogTime, formatEventTime, formatStageTimeRange, handlingSpan, isRequestComplete, processingSpans, requestDuration, sortEvents, stageTimeline } from '@/utils/log'

const props = defineProps({ stage: { type: Object, required: true }, requestId: { type: String, required: true }, compact: Boolean, defaultExpanded: Boolean, expandFailure: Boolean, locked: Boolean, caller: {type:String,default:''}, focusedEvent: { type: Object, default: null }, requestSummary: { type: Object, default: null }, failureDescription: String })
const expanded = ref(props.defaultExpanded)
const isHandling = computed(() => props.stage.key === 'ABIS_HANDLING')
const span = computed(() => {
  if (!isHandling.value) return props.stage
  const handling = handlingSpan(props.stage)
  return {
    startedAt: handling.startedAt ?? props.requestSummary?.receivedAt,
    endedAt: handling.endedAt ?? props.requestSummary?.responseSentAt,
  }
})
const showsRequestTotal = computed(() => isHandling.value && props.requestSummary && isRequestComplete(props.requestSummary))
const duration = computed(() => showsRequestTotal.value
  ? requestDuration(props.requestSummary).text
  : formatDuration(durationMs(span.value.startedAt, span.value.endedAt)))
const events = computed(() => sortEvents(props.stage.events))
const received = computed(() => events.value.filter(event => event.kind === 'RECEIVED'))
const responded = computed(() => events.value.filter(event => event.kind === 'RESPONDED'))
const receivedAt = computed(() => received.value[0]?.at ?? props.requestSummary?.receivedAt)
const respondedAt = computed(() => responded.value[0]?.at ?? props.requestSummary?.responseSentAt)
const timeline = computed(() => stageTimeline(props.stage))
const processing = computed(() => processingSpans(props.stage).map(execution => ({
  ...execution,
  description: execution.end?.description || execution.start?.description,
  errorCode: execution.end?.errorCode || execution.start?.errorCode,
  failed: execution.end?.status === 'FAILED',
})))
const extraFailureDescription = computed(() => props.failureDescription && !processing.value.some(execution =>
  execution.description === props.failureDescription))
const enrollmentSucceeded = computed(() => props.requestSummary?.api === 'enrollment' && props.requestSummary?.result === 'success')
const attention = computed(() => props.stage.applicable !== false && (props.stage.retryPending || ['FAILED', 'UNKNOWN'].includes(props.stage.status)))
const statusLabel = computed(() => {
  const key = props.stage.applicable === false ? 'notApplicable' : props.stage.retryPending ? 'retryPending' : props.stage.status
  return logLabel('stageStatuses', key, logText('stageStatuses.UNKNOWN'))
})
const panelId = computed(() => `events-${props.stage.instanceId}`)
function containsEvent(stage, id) { return stage.events?.some(event => event.id === id) || stage.children?.some(child => containsEvent(child, id)) }
watch(() => props.focusedEvent, target => { if (target && containsEvent(props.stage, target.id)) expanded.value = true }, { immediate: true })
function focused(...events) { return !!props.focusedEvent?.id && events.some(event => event?.id === props.focusedEvent.id) }
function entryPayload(event) {
  const payload = logText('events.payload', { userId: event.payload?.userId || '—', api: apiTypeLabel(event.payload?.api) })
  return props.caller ? `${payload} · ${logText('events.caller', { caller: props.caller })}` : payload
}
</script>

<template>
  <article class="request-stage" :data-stage="stage.key" :data-attempt="stage.attemptId" :class="{ 'needs-attention': attention, 'not-applicable': stage.applicable === false, 'compact-stage': compact }">
    <component :is="locked ? 'div' : 'button'" :type="locked ? undefined : 'button'" class="stage-toggle" :aria-expanded="expanded" :aria-controls="panelId" @click="!locked && (expanded = !expanded)">
      <span class="stage-heading">
        <span class="stage-name">{{ logLabel('stages', stage.key) }}</span>
        <el-tag class="stage-state" :type="stage.applicable === false ? 'info' : stage.retryPending ? 'warning' : STAGE_STATUS_TYPE[stage.status] || 'warning'">{{ statusLabel }}</el-tag>
        <span class="stage-duration" :class="{ 'stage-duration--total': showsRequestTotal }">
          <span v-if="showsRequestTotal" class="stage-duration-label">{{ logText('duration.exportTotal') }}</span>
          <span class="stage-duration-value">{{ duration }}</span>
        </span>
        <UiIcon class="stage-chevron" :class="{ expanded }" name="arrow" :size="16" />
      </span>
    </component>
    <div v-if="expanded" :id="panelId" class="stage-events">
      <slot name="summary" />
      <div v-if="!$slots.events" class="stage-metadata"><code>{{ stage.key }}</code><span aria-hidden="true">·</span><span class="stage-bounds">{{ formatStageTimeRange(span.startedAt, span.endedAt) }}</span></div>
      <slot v-if="$slots.events" name="events" />
      <template v-else-if="isHandling && stage.applicable !== false">
        <ol class="handling-events event-timeline">
          <li class="handling-received event-entry" data-handling-item="received">
            <time class="event-time" :datetime="receivedAt" :title="formatLogTime(receivedAt)">{{ formatEventTime(receivedAt) }}</time>
            <span class="event-node" aria-hidden="true" />
            <div class="event-content"><h4>{{ logText('events.received') }}</h4>
              <div v-for="event in received" :key="event.id" :data-event-id="event.id" :class="{ 'focused-event': focused(event) }">
                <div class="event-heading"><el-tag size="small" :type="event.status === 'FAILED' ? 'danger' : 'success'">{{ logLabel('eventStatuses', event.status) }}</el-tag></div>
                <p class="entry-payload">{{ entryPayload(event) }}</p>
                <p v-if="event.errorCode">{{ logText('events.errorCode') }} · <code>{{ event.errorCode }}</code></p><p v-if="event.description">{{ event.description }}</p>
                <p v-if="event.observedAt" class="late-event">{{ logText('events.observedAt', { time: formatLogTime(event.observedAt) }) }}</p>
              </div>
              <p v-if="!received.length && !receivedAt">{{ logText('events.missingReceived') }}</p>
            </div>
          </li>
          <li v-if="processing.length || failureDescription || enrollmentSucceeded" class="event-entry" data-handling-item="processing">
            <time class="event-time" :datetime="processing[0]?.start?.at" :title="formatLogTime(processing[0]?.start?.at)">{{ formatEventTime(processing[0]?.start?.at) }}</time>
            <span class="event-node" aria-hidden="true" />
            <div class="event-content"><h4>{{ logText('events.processing') }}</h4>
              <p v-if="extraFailureDescription" class="failure-description"><strong>{{ logText('events.failureReason') }}</strong> {{ failureDescription }}</p>
              <p v-if="enrollmentSucceeded">{{ logText('summary.success', { action: logText('summary.actions.enrollment') }) }}</p>
              <div v-for="execution in processing" :key="execution.executionId" class="processing-execution" :data-event-id="execution.end?.id || execution.start?.id" :data-event-start-id="execution.start?.id" :class="{ 'focused-event': focused(execution.start, execution.end) }">
                <div class="event-heading"><strong v-if="processing.length > 1">{{ execution.executionId }}</strong><el-tag size="small" :type="execution.failed ? 'danger' : execution.end ? 'success' : 'primary'">{{ execution.end ? logLabel('eventStatuses', execution.end.status) : logText('results.running') }}</el-tag></div>
                <div v-if="execution.failed && (execution.description || execution.errorCode)" class="processing-failure">
                  <p v-if="execution.description" class="failure-description"><strong>{{ logText('events.failureReason') }}</strong> {{ execution.description }}</p>
                  <p v-if="execution.errorCode">{{ logText('events.errorCode') }} · <code>{{ execution.errorCode }}</code></p>
                </div>
                <div class="processing-times">
                  <p>{{ logText('events.startedAt', { time: formatLogTime(execution.start?.at) }) }}</p>
                  <p>{{ logText('events.endedAt', { time: formatLogTime(execution.end?.at) }) }}</p>
                </div>
                <p v-if="!execution.failed && execution.errorCode">{{ logText('events.errorCode') }} · <code>{{ execution.errorCode }}</code></p>
                <p v-if="!execution.failed && execution.description">{{ execution.description }}</p>
              </div>
            </div>
          </li>
          <li class="event-entry" data-handling-item="responded">
            <time class="event-time" :datetime="respondedAt" :title="formatLogTime(respondedAt)">{{ formatEventTime(respondedAt) }}</time>
            <span class="event-node" aria-hidden="true" />
            <div class="event-content"><h4>{{ logText('events.responded') }}</h4>
              <div v-for="event in responded" :key="event.id" class="response-event" :data-response-event="event.id" :data-event-id="event.id" :class="{ 'focused-event': focused(event) }">
                <div class="event-heading"><el-tag size="small" :type="event.status === 'FAILED' ? 'danger' : 'success'">{{ logLabel('eventStatuses', event.status) }}</el-tag></div>
                <p v-if="event.errorCode">{{ logText('events.errorCode') }} · <code>{{ event.errorCode }}</code></p><p v-if="event.description">{{ event.description }}</p>
              </div><p v-if="!responded.length && !respondedAt">{{ logText('events.missingResponded') }}</p>
            </div>
          </li>
        </ol>
      </template>
      <ol v-else-if="timeline.length" class="event-list event-timeline">
        <li v-for="entry in timeline" :key="entry.key" class="event-entry" :class="{ 'handling-entry': entry.type === 'handling', 'focused-event': entry.type === 'event' && focused(entry.event) }" :data-event-id="entry.event?.id" :data-event-status="entry.event?.status" :data-event-kind="entry.type === 'event' ? entry.event.kind : 'ABIS_HANDLING'" :data-entry-at="entry.at || ''" :data-entry-attempt="entry.stage?.attemptId || entry.event?.attemptId">
          <time class="event-time" :datetime="entry.at || undefined" :title="formatLogTime(entry.at)">{{ formatEventTime(entry.at) }}</time>
          <span class="event-node" :class="{ 'event-node--handling': entry.type === 'handling' }" aria-hidden="true" />
          <div class="event-content">
            <RequestLogStage v-if="entry.type === 'handling'" :stage="entry.stage" :request-id="requestId" compact :caller="caller" :focused-event="focusedEvent" />
            <template v-else>
              <div class="event-heading"><strong>{{ entry.event.action }}</strong><el-tag v-if="!['CALL_STARTED','PUBLISH_STARTED'].includes(entry.event.kind)" :type="entry.event.status === 'FAILED' ? 'danger' : entry.event.status === 'SUCCESS' ? 'success' : 'info'" size="small">{{ logLabel('eventStatuses', entry.event.status, '—') }}</el-tag><span v-if="['CALL_STARTED','PUBLISH_STARTED'].includes(entry.event.kind) && entry.event.attemptId" class="event-attempt">{{ entry.event.attemptId }}</span><span v-if="entry.event.note" class="event-note">{{ entry.event.note }}</span></div>
              <p v-if="entry.event.kind === 'RECEIVED'" class="entry-payload">{{ entryPayload(entry.event) }}</p>
              <p v-if="entry.event.errorCode">{{ logText('events.errorCode') }} · <code>{{ entry.event.errorCode }}</code></p><p v-if="entry.event.description">{{ entry.event.description }}</p>
            </template>
          </div>
        </li>
      </ol>
      <p v-else class="section-help">{{ logText(stage.applicable === false ? 'events.notApplicable' : 'events.empty') }}</p>
    </div>
  </article>
</template>

<style scoped>
.focused-event { background: #fff5dc; outline: 2px solid #e8b34d; outline-offset: 3px; border-radius: 3px; }
.request-stage { min-width: 0; border: 1px solid var(--abis-border); border-radius: 8px; }
.stage-toggle { display: block; width: 100%; min-height: 42px; padding: 8px 12px; border: 0; border-radius: 7px; background: #f7f9fc; text-align: left; color: var(--el-text-color-primary); }
.stage-toggle[aria-expanded="true"] { border-radius: 7px 7px 0 0; }
.needs-attention > .stage-toggle { background: #fffbf5; }
button.stage-toggle:hover { background: #eef3fb; }
button.stage-toggle:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
.stage-heading { display: flex; align-items: center; gap: 8px; }.stage-name { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 15px; font-weight: 600; }
.stage-state { flex-shrink: 0; min-width:64px; justify-content:center; }.stage-chevron.expanded { transform: rotate(90deg); }
.stage-duration { color: var(--el-text-color-regular); font-size: 12px; white-space: nowrap; min-width:72px; text-align:right; flex-shrink:0; font-variant-numeric: tabular-nums; }.stage-events { padding: 10px 12px 12px; border-top: 1px solid var(--abis-border); }
.stage-heading .stage-duration--total { min-width: 0; flex-shrink: 1; white-space: normal; }
.stage-duration-label { margin-inline-end: 5px; color: var(--abis-muted); }
.stage-duration-value { white-space: nowrap; }
.event-timeline { margin: 0; padding: 0; list-style: none; }
.event-entry { display: grid; grid-template-columns: 94px 14px minmax(0,1fr); column-gap: 10px; position: relative; padding-bottom: 22px; }
.event-entry:last-child { padding-bottom: 0; }
.event-entry::before { content: ''; position: absolute; left: 110px; top: 10px; bottom: -10px; width: 1px; background: #ccd7e5; }
.event-entry:last-child::before { display: none; }
.event-time { font-family: ui-monospace,SFMono-Regular,Consolas,monospace; font-size: 12px; line-height: 22px; color: var(--abis-muted); white-space: nowrap; }
.event-node { width: 7px; height: 7px; border-radius: 50%; background: #7595bd; margin: 8px auto 0; z-index: 1; }
.event-node--handling { width: 8px; height: 8px; background: #fff; border: 2px solid #7595bd; }
.event-entry[data-event-status="FAILED"] > .event-node { background: var(--el-color-danger); }
.event-content { min-width: 0; }.event-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 6px; font-size: 13px; }
.event-heading strong { font-weight: 600; }
.event-attempt, .event-note { color: var(--abis-muted); font-size: 12px; overflow-wrap: anywhere; }
p { margin: 6px 0 0; overflow-wrap: anywhere; color: var(--abis-muted); font-size: 13px; line-height: 1.8; }
.failure-description { color: var(--el-text-color-primary); }
.failure-description strong { margin-inline-end: 4px; font-weight: 600; }
.processing-times, .processing-failure { display: flex; flex-wrap: wrap; column-gap: 20px; }
code { color: var(--el-text-color-regular); overflow-wrap: anywhere; }h4 { margin: 0 0 10px; color: var(--el-text-color-primary); font-size: 13px; font-weight: 600; }
.processing-execution + .processing-execution { margin-top: 14px; }.late-event { color: var(--el-color-warning); }
.stage-metadata { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; margin-bottom: 16px; font-size: 12px; line-height: 1.8; color: var(--abis-muted); }.stage-bounds { min-width: 0; overflow-wrap: anywhere; }
.compact-stage { margin: 0; border: 0; border-radius: 0; overflow: visible; }
.compact-stage > .stage-toggle { min-height: 24px; padding: 0; background: transparent; }
.compact-stage > .stage-toggle:hover { color: var(--el-color-primary); }
.compact-stage .stage-heading { flex-wrap: wrap; gap: 6px; }
.compact-stage .stage-name { font-size: 13px; }
.compact-stage > .stage-events { margin-top: 14px; padding: 0 0 0 8px; border-top: 0; }
@media(max-width:600px) {
  .stage-toggle { padding-inline: 8px; }.stage-events { padding-inline: 8px; }.stage-state { min-width:52px; }.stage-duration { min-width:55px; }
  .event-entry { grid-template-columns: 92px 10px minmax(0,1fr); column-gap: 7px; }.event-entry::before { left: 103.5px; }
  .compact-stage > .stage-events { padding-left: 0; }
  .compact-stage .event-entry { grid-template-columns: minmax(0,1fr); row-gap: 6px; padding-left: 10px; }
  .compact-stage .event-entry::before { left: 2px; }.compact-stage .event-node { position: absolute; left: -1px; top: 0; margin-top: 8px; grid-column: auto; grid-row: auto; }
  .compact-stage .event-time { padding-left: 4px; }.compact-stage .event-content { padding-left: 4px; }
}
@media(max-width:360px) {
  .event-entry { grid-template-columns: 10px minmax(0,1fr); row-gap: 6px; }
  .event-entry::before { left: 4.5px; }
  .event-time, .event-content { grid-column: 2; }
  .event-node { grid-column: 1; grid-row: 1; }
  .compact-stage .event-time, .compact-stage .event-content { grid-column: 1; }
}
</style>
