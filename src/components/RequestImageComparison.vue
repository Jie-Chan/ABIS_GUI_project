<script setup>
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import api from '@/api'
import { useMock } from '@/api/config'
import CurrentUserImage from '@/components/CurrentUserImage.vue'
import { t } from '@/locales'
import { logText } from '@/locales/logs.js'
const props = defineProps({ active: Boolean, record: { type: Object, required: true }, responseBody: { default: null } })
const comparison = shallowRef(null)
const loading = ref(false)
const failure = shallowRef(null)
const error = computed(() => failure.value ? failure.value.message || logText('comparison.readFailed') : '')
const groupIndex = ref(0)
const selectedIndex = ref(0)
const groups = computed(() => comparison.value?.groups ?? [])
const group = computed(() => groups.value[groupIndex.value])
const probe = computed(() => group.value?.probe)
const feature = computed(() => comparison.value?.feature ?? props.record.feature)
const probePosition = computed(() => probe.value?.fingerPosition ?? props.record.fingerPosition)
const mockComplete = computed(() => Array.isArray(props.responseBody?.candidates) && (
  props.record.mode === 'sync' ? props.record.result === 'success' : props.responseBody.code === 'SUCCESS'
))
const complete = computed(() => useMock ? mockComplete.value : comparison.value?.complete)
const emptyResult = computed(() => {
  if (props.record.result === 'failure') return logText('comparison.failure')
  if (complete.value) return logText('comparison.empty')
  return logText(['running', 'waiting'].includes(props.record.result) ? 'comparison.waiting' : 'comparison.missing')
})
const candidates = computed(() => {
  if (!useMock) return group.value?.candidates ?? []
  return mockComplete.value ? props.responseBody.candidates : []
})
const candidate = computed(() => candidates.value[selectedIndex.value] || null)
let request

async function loadComparison() {
  if (request) return
  const controller = new AbortController()
  request = controller
  loading.value = true
  failure.value = null
  try {
    const result = await api.getLogComparisonImages(props.record.requestId, { signal: controller.signal })
    if (controller.signal.aborted) return
    comparison.value = result
    if (groupIndex.value >= result.groups.length) groupIndex.value = 0
  } catch (e) {
    if (!controller.signal.aborted) failure.value = e
  } finally {
    request = undefined
    loading.value = false
  }
}

watch(() => props.active, active => {
  if (active && !useMock && !comparison.value) loadComparison()
}, { immediate: true })
onScopeDispose(() => request?.abort())
watch(() => props.record.requestId, () => { selectedIndex.value = 0 })
watch(candidates, (values, previous) => {
  const selected = previous?.[selectedIndex.value]
  const index = selected ? values.findIndex(value => value.userId === selected.userId && value.fingerPosition === selected.fingerPosition && value.rank === selected.rank) : -1
  selectedIndex.value = index >= 0 ? index : 0
})
watch(groupIndex, () => { selectedIndex.value = 0 }, { flush: 'post' })
</script>

<template>
  <section class="request-image-comparison" :aria-label="logText('comparison.title')">
    <el-skeleton v-if="loading" :rows="3" animated :aria-label="logText('comparison.loading')" />
    <el-alert v-else-if="error" :title="error" type="error" :closable="false" show-icon>
      <el-button link type="primary" @click="loadComparison">{{ t('common.retry') }}</el-button>
    </el-alert>
    <template v-else>
      <div v-if="useMock || groups.length > 1 || candidates.length > 1" class="comparison-toolbar" :class="{ 'has-candidate-controls': groups.length > 1 || candidates.length > 1 }">
        <el-select v-if="groups.length > 1" v-model="groupIndex" class="probe-select" :aria-label="logText('comparison.probeItem')">
          <el-option v-for="(_, index) in groups" :key="index" :value="index" :label="logText('comparison.probeOption', { number: index + 1 })" />
        </el-select>
        <div v-if="candidates.length > 1" class="candidate-list" role="group" :aria-label="logText('comparison.candidateControls')">
          <button v-for="(_, index) in candidates" :key="index" type="button" :aria-pressed="selectedIndex === index" class="candidate-choice" @click="selectedIndex = index">{{ logText('comparison.candidateOption', { number: index + 1 }) }}</button>
        </div>
        <p v-if="useMock" class="comparison-source" role="note">{{ logText('comparison.imageSource') }}</p>
      </div>
      <div class="comparison-grid">
        <CurrentUserImage
          :title="logText('comparison.probeImage')"
          :user-id="probe ? probe.userId : record.userId"
          :feature="feature"
          :finger-position="probePosition"
          :image-url="useMock ? undefined : probe?.imageUrl ?? null"
          @retry="loadComparison"
        />
        <CurrentUserImage
          :title="logText('comparison.candidateImage')"
          :user-id="candidate?.userId"
          :feature="feature"
          :finger-position="candidate?.fingerPosition ?? probePosition"
          :image-url="useMock ? undefined : candidate?.imageUrl ?? null"
          :empty-message="candidate ? '' : emptyResult"
          @retry="loadComparison"
        >
          <template #heading><p v-if="candidate" class="candidate-result"><span class="response-origin">{{ logText('comparison.responseOrigin') }}</span><span>{{ logText('comparison.rank', { rank: candidate.rank ?? '—' }) }}</span><span>{{ logText('comparison.score', { score: candidate.score ?? '—' }) }}</span></p></template>
        </CurrentUserImage>
      </div>
    </template>
  </section>
</template>

<style scoped>
.comparison-toolbar { display: none; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 10px; }
.comparison-toolbar.has-candidate-controls, .request-image-comparison:has(.comparison-image[data-image-state="available"]) .comparison-toolbar { display: flex; }
.comparison-source { flex: 0 0 auto; max-width: 100%; margin: 0 0 0 auto; color: var(--abis-muted); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.comparison-toolbar:not(.has-candidate-controls) .comparison-source { margin-left: 0; }
.probe-select { width: 140px; }
.candidate-list { display: flex; flex: 0 0 auto; flex-wrap: wrap; gap: 8px; min-width: 0; max-width: 100%; }.candidate-choice { flex-shrink: 0; padding: 7px 10px; border: 1px solid var(--abis-border); border-radius: 6px; background: #fff; color: var(--el-text-color-regular); font-size: 13px; overflow-wrap: anywhere; cursor: pointer; }.candidate-choice[aria-pressed="true"] { color: var(--el-color-primary); border-color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
.comparison-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; }
.response-origin { color: var(--abis-muted); font-size: 11px; }
.candidate-result { display: flex; flex-wrap: wrap; align-content: start; gap: 6px 10px; margin: 0; color: var(--el-text-color-regular); font-size: 12px; overflow-wrap: anywhere; }
@media(max-width:600px){.comparison-grid { grid-template-columns: minmax(0,1fr); gap: 24px; }}
</style>

<style scoped>
@media(min-width:601px) {
 .request-image-comparison { display: flex; flex-direction: column; height: 100%; min-height: 0; }
 .comparison-toolbar { flex-shrink: 0; gap: 8px; margin-bottom: 8px; }
 .candidate-list { gap: 6px; }.candidate-choice { min-width: 76px; padding: 5px 8px; }
 .comparison-grid { flex: 1; min-height: 0; grid-template-rows: auto auto minmax(50px,1fr) auto; row-gap: 6px; }
 .comparison-grid :deep(.comparison-image) { display: grid; grid-row: span 4; grid-template-rows: subgrid; min-height: 0; }
 .comparison-grid :deep(.image-heading) { display: grid; grid-row: span 2; grid-template-rows: subgrid; align-items: start; }
 .comparison-grid :deep(.comparison-frame) { height: auto; min-height: 0; }
 .comparison-grid :deep(.image-heading),.comparison-grid :deep(.image-user) { margin: 0; }
}
</style>
