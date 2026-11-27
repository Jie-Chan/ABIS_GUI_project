<script setup>
import { computed, ref, watch } from 'vue'
import EnrollmentImage from '@/components/EnrollmentImage.vue'
import { FINGER_HANDS, fingerLabel } from '@/constants/applicant'
import { latestEnrollmentRecord } from '@/utils/applicant'
import { t } from '@/locales'
import { applicantText } from '@/locales/applicants'
import { modalityLabel } from '@/locales/logs'
const props = defineProps({
  records: { type: Array, default: () => [] },
  feature: { type: String, required: true },
  fingerSlots: { type: Array, default: () => [] },
  fingerPreview: { type: Function, default: record => ({ record }) },
})
const failedImages = ref(new Set())
watch([() => props.records, () => props.fingerSlots], () => { failedImages.value = new Set() })
function recordState(record, loading) {
  if (loading) return applicantText('image.loading')
  if (!record) return applicantText('image.noEnrollment')
  return applicantText(!record.imageUrl || failedImages.value.has(record.imageUrl) ? 'image.unavailable' : 'image.enrolled')
}
const emptyLabel = label => applicantText('image.labelWithStatus', { label, status: recordState(null) })
const face = computed(() => latestEnrollmentRecord(props.records.filter(record => record.feature === 'face')))
const hands = computed(() => FINGER_HANDS.map(key => ({
  key,
  label: t(`applicants.hands.${key}`),
  slots: props.fingerSlots.filter(slot => slot.hand === key).map(slot => ({
    ...slot,
    label: fingerLabel(slot.key),
    ...props.fingerPreview(slot.record),
  })),
})))
</script>
<template>
  <div v-if="feature === 'face'" class="list-face">
    <EnrollmentImage v-if="face" :record="face" :show-quality="false" :interactive="false" @unavailable="url => failedImages.add(url)" />
    <span v-else class="face-placeholder" role="img" :aria-label="emptyLabel(modalityLabel('face'))">—</span>
  </div>
  <div v-else class="finger-group"><div class="list-fingers" :aria-label="applicantText('image.tenFingers')">
    <div v-for="hand in hands" :key="hand.key" class="hand-strip" :aria-label="hand.label">
      <div v-for="slot in hand.slots" :key="slot.key" class="list-finger" :data-finger="slot.key" :title="`${slot.label} · ${recordState(slot.record, slot.loading)}`">
        <EnrollmentImage v-if="slot.record" :record="slot.record" :loading="slot.loading" :show-quality="false" :interactive="false" @unavailable="url => failedImages.add(url)" />
        <span v-else class="finger-placeholder" :aria-label="emptyLabel(slot.label)">—</span>
      </div>
    </div>
  </div></div>
</template>
<style scoped>
.list-face { width: 48px; }.list-face :deep(.enrollment-image),.face-placeholder { height: 62px; }
.finger-group { min-width: 0; }
.list-fingers { display: flex; gap: 10px; }
.hand-strip { display: grid; flex: 1; min-width: 0; grid-template-columns: repeat(5,minmax(0,1fr)); gap: 4px; }
.list-finger { min-width: 0; }.list-finger :deep(.enrollment-image),.finger-placeholder { height: 46px; border-radius: 3px; }
.list-finger :deep(.image-frame) { padding: 2px; }
.list-finger :deep(.image-unavailable) { font-size: 10px; line-height: 1.2; overflow-wrap: anywhere; }
.face-placeholder,.finger-placeholder { display: grid; place-items: center; box-sizing: border-box; border: 1px dashed var(--abis-border); background: #f7f9fc; color: var(--abis-muted); }
@media(max-width:1199px) { .list-fingers { flex-direction: column; gap: 6px; }.hand-strip { flex: auto; } }
</style>
