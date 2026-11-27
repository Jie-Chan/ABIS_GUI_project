<script setup>
import { computed, ref, watch } from 'vue'
import AccountWatermark from '@/components/AccountWatermark.vue'
import { fingerLabel } from '@/constants/applicant'
import { applicantText, enrollmentImageDescription } from '@/locales/applicants'
const props = defineProps({ record: { type: Object, required: true }, large: Boolean, loading: Boolean, interactive: { type: Boolean, default: true }, showQuality: { type: Boolean, default: true } })
const emit = defineEmits(['open', 'unavailable'])
const failed = ref(false)
const imageLoaded = ref(false)
const imageElement = ref(null)
const hasImage = computed(() => !props.loading && !!props.record.imageUrl && !failed.value)
const pending = computed(() => props.loading || (hasImage.value && !imageLoaded.value))
const supportsPreview = computed(() => !props.large && props.interactive && hasImage.value)
const canOpen = computed(() => supportsPreview.value && imageLoaded.value)
const imageStatus = computed(() => {
  if (pending.value) return applicantText('image.loading')
  return hasImage.value ? '' : applicantText('image.unavailable')
})
const quality = computed(() => Number.isFinite(props.record.qualityScore) ? props.record.qualityScore : '—')
const imageDescription = computed(() => enrollmentImageDescription(props.record.userId, props.record.feature,
  props.record.feature === 'finger' ? fingerLabel(props.record.fingerPosition) : undefined))
const missingQuality = computed(() => props.showQuality && quality.value === '—')
const accessibleLabel = computed(() => [
  canOpen.value ? applicantText('image.view', { image: imageDescription.value }) : imageDescription.value,
  imageStatus.value,
  props.showQuality && (missingQuality.value ? applicantText('image.qualityMissing') : applicantText('image.qualityValue', { value: quality.value })),
].filter(Boolean).join(' · '))
watch([() => props.record.imageUrl, () => props.loading], () => {
  failed.value = false
  imageLoaded.value = false
})

function handleLoad(event) {
  if (event.currentTarget === imageElement.value) imageLoaded.value = true
}

function handleError(event) {
  if (event.currentTarget !== imageElement.value) return
  failed.value = true
  imageLoaded.value = false
  emit('unavailable', props.record.imageUrl)
}
</script>
<template>
  <el-tooltip :content="applicantText('image.qualityMissing')" :disabled="!missingQuality" :trigger="['hover', 'focus']" placement="top">
  <component :is="supportsPreview ? 'button' : 'div'" :type="supportsPreview ? 'button' : undefined" class="enrollment-image" :class="{ large, interactive: canOpen }" :role="supportsPreview ? undefined : 'img'" :tabindex="!supportsPreview && missingQuality ? 0 : undefined" :disabled="supportsPreview && pending ? true : undefined" :aria-label="accessibleLabel" :aria-busy="pending || undefined" @click="canOpen && emit('open', record)">
    <span class="image-frame">
      <img v-if="hasImage" v-show="imageLoaded" :key="record.imageUrl" ref="imageElement" :src="record.imageUrl" :alt="imageDescription" @load="handleLoad" @error="handleError" />
      <span v-if="imageStatus" class="image-unavailable">{{ imageStatus }}</span>
      <AccountWatermark v-if="large && imageLoaded && imageElement" :image="imageElement" />
    </span>
    <span v-if="showQuality" class="quality-score" :class="{ 'quality-score--missing': missingQuality }" :aria-label="missingQuality ? applicantText('image.qualityMissing') : applicantText('image.labelWithStatus', { label: applicantText('image.quality'), status: quality })"><span class="quality-value">{{ quality }}</span></span>
  </component>
  </el-tooltip>
</template>
<style scoped>
.enrollment-image { box-sizing: border-box; display: flex; flex-direction: column; width: 100%; height: 155px; padding: 0; background: #f4f7fb; border: 1px solid var(--abis-border); border-radius: 7px; overflow: hidden; color: var(--abis-muted); }
.image-frame { box-sizing: border-box; display: flex; align-items: center; justify-content: center; flex: 1; min-width: 0; min-height: 0; width: 100%; padding: 5px; }
.large .image-frame { position: relative; }
.enrollment-image img { display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; max-width: 100%; max-height: 100%; object-fit: contain; }
.enrollment-image.interactive:not(.large):hover { border-color: var(--el-color-primary); }
.image-unavailable { font-size: 12px; }
.quality-score { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 100%; min-height: 28px; padding: 4px 8px; background: #dce9f9; color: #315d8f; font-size: 12px; line-height: 18px; }
.quality-value { font-weight: 600; font-variant-numeric: tabular-nums; }
.quality-score--missing { background: #e8edf3; color: var(--abis-muted); }
.large { height: min(52vh,430px); }
</style>
