<script setup>
import { onScopeDispose, ref, watch } from 'vue'
import api from '@/api'
import UiIcon from '@/components/UiIcon.vue'
import AccountWatermark from '@/components/AccountWatermark.vue'
import { fingerLabel } from '@/constants/applicant'
import { t } from '@/locales'
import { logText } from '@/locales/logs.js'
import { consoleDisplayConfig } from '@/utils/consoleDisplay'

const props = defineProps({ title: String, userId: { default: null }, feature: String, fingerPosition: { default: null }, imageUrl: { type: String, default: undefined }, emptyMessage: { default: '' } })
const emit = defineEmits(['retry'])
const { logImagePreview } = consoleDisplayConfig
const state = ref('missing')
const image = ref(null)
const imageLoaded = ref(false)
const previewVisible = ref(false)
const previewImage = ref(null)
let sequence = 0
async function loadImage() {
  const current = ++sequence
  image.value = null
  imageLoaded.value = false
  previewVisible.value = false
  if (props.emptyMessage || (!props.userId && props.imageUrl === undefined)) { state.value = 'missing'; return }
  if (props.imageUrl !== undefined) {
    if (props.imageUrl) image.value = { imageUrl: props.imageUrl, fingerPosition: props.fingerPosition, key: current }
    state.value = props.imageUrl ? 'available' : 'missing'
    return
  }
  state.value = 'loading'
  try {
    const result = await api.getUserImage({ userId: props.userId, feature: props.feature, fingerPosition: props.fingerPosition })
    if (current !== sequence) return
    if (result?.userId !== props.userId || result.feature !== props.feature
      || (props.feature === 'finger' && props.fingerPosition && result.fingerPosition !== props.fingerPosition)) {
      state.value = 'missing'; return
    }
    image.value = { ...result, key: current }
    state.value = result.status === 'deleted' ? 'deleted' : result.status === 'available' && result.imageUrl ? 'available' : 'missing'
  } catch {
    if (current === sequence) state.value = 'failed'
  }
}
function retryImage() {
  if (props.imageUrl === undefined) loadImage()
  else emit('retry')
}
watch([
  () => props.userId,
  () => props.feature,
  () => props.fingerPosition,
  () => props.imageUrl,
  () => Boolean(props.emptyMessage),
], loadImage, { immediate: true })
onScopeDispose(() => { sequence++ })
</script>

<template>
  <article class="comparison-image" :aria-label="title" :data-image-state="emptyMessage ? 'empty' : state">
    <header class="image-heading"><div class="image-title"><h3>{{ title }}</h3><span v-if="feature === 'finger' && !emptyMessage" class="image-position">{{ fingerLabel(image?.fingerPosition || fingerPosition) }}</span></div><slot name="heading" /></header>
    <div class="comparison-frame" :aria-busy="!emptyMessage && (state === 'loading' || (state === 'available' && !imageLoaded))" aria-live="polite">
      <template v-if="!emptyMessage && state === 'available'">
        <button type="button" class="zoom-trigger" :disabled="!imageLoaded" :aria-label="logText('image.zoom', { title })" @click="previewVisible = true"><img :key="image.key" :src="image.imageUrl" :alt="`${title} ${userId} ${feature === 'face' ? logText('modalities.face') : fingerLabel(image.fingerPosition)}`" :class="{ pending: !imageLoaded }" @load="imageLoaded = true" @error="state = 'failed'" /></button>
        <span v-if="!imageLoaded" class="image-loading">{{ logText('image.loading') }}</span>
      </template>
      <div v-else class="image-placeholder">
        <UiIcon :name="emptyMessage ? 'search' : feature === 'finger' ? 'fingerprint' : 'face'" :size="44" />
        <p>{{ emptyMessage || logText(`image.${state}`) }}</p>
        <el-button v-if="!emptyMessage && state === 'failed'" link type="primary" :aria-label="logText('image.reloadImage', { title })" @click="retryImage">{{ logText('image.reload') }}</el-button>
      </div>
    </div>
    <p class="image-user">{{ logText('image.userId') }}<span>{{ userId || '—' }}</span></p>
    <el-dialog v-model="previewVisible" :title="`${title} · ${userId || '—'}`" :width="`min(${logImagePreview.width}px, calc(100vw - 24px))`" align-center append-to-body class="comparison-preview">
      <p class="preview-user">{{ logText('image.userId') }}{{ userId }}<template v-if="feature === 'finger'"> · {{ fingerLabel(image?.fingerPosition || fingerPosition) }}</template></p>
      <div v-if="previewVisible && imageLoaded" class="preview-image-frame">
        <img ref="previewImage" class="preview-image" :src="image.imageUrl" :alt="`${title} ${userId}`" :style="{ height: `min(64dvh, ${logImagePreview.maxImageHeight}px)` }" />
        <AccountWatermark v-if="previewImage" :image="previewImage" />
      </div>
      <template #footer><el-button @click="previewVisible = false">{{ t('common.closePreview') }}</el-button></template>
    </el-dialog>
    <slot />
  </article>
</template>

<style scoped>
.comparison-image { min-width: 0; }
.preview-image-frame { position: relative; }
.image-heading { display: flex; flex-direction: column; align-items: stretch; gap: 6px; min-height: 24px; margin-bottom: 8px; }
.image-title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; min-height: 24px; }
h3 { margin: 0; color: var(--el-text-color-primary); font-size: 14px; }
.comparison-frame { position: relative; display: grid; place-items: center; height: clamp(110px,calc(100vh - 640px),240px); padding: 10px; background: #f4f7fb; border: 1px solid var(--abis-border); border-radius: 8px; overflow: hidden; }
.zoom-trigger { display: block; width: 100%; height: 100%; min-height: 0; padding: 0; border: 0; background: transparent; cursor: zoom-in; }.preview-image { display: block; width: 100%; object-fit: contain; background: #f4f7fb; }.preview-user { margin: 0 0 12px; font-size: 13px; color: var(--abis-muted); }
.comparison-frame img { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; }.comparison-frame img.pending { opacity: 0; }
.image-placeholder { display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; color: var(--abis-muted); font-size: 13px; }.image-placeholder .ui-icon { color: #bfcbda; }
.image-placeholder p { margin: 0; line-height: 1.7; }.image-loading { position: absolute; color: var(--abis-muted); font-size: 13px; }
.image-user { margin: 8px 0 0; font-size: 13px; color: var(--el-text-color-regular); overflow-wrap: anywhere; }.image-user span { font-family: ui-monospace,SFMono-Regular,Consolas,monospace; }
.image-position { margin: 0; color: var(--abis-muted); font-size: 12px; }
@media(max-width:600px){.comparison-frame { height: 240px; }}
</style>
