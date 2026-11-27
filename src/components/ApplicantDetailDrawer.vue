<script setup>
import { computed, ref, watch } from 'vue'
import { FINGER_HANDS, fingerLabel } from '@/constants/applicant'
import { formatDisplayDateTime } from '@/utils/datetime'
import { fingerprintSlots, latestEnrollmentRecord } from '@/utils/applicant'
import { DEFAULT_APPLICANT_DISPLAY } from '@/utils/applicantDisplay'
import EnrollmentImage from '@/components/EnrollmentImage.vue'
import { useWsqPreviews } from '@/composables/useWsqPreviews'
import { t } from '@/locales'
import { applicantText, enrollmentImageDescription } from '@/locales/applicants'
import { logText, modalityLabel } from '@/locales/logs.js'
const visible = defineModel({ type: Boolean, default: false })
const props = defineProps({
  detail: { type: Object, default: null },
  loading: Boolean,
  error: { type: String, default: '' },
  formatTime: { type: Function, default: formatDisplayDateTime },
  imagePreview: { type: Object, default: () => DEFAULT_APPLICANT_DISPLAY.imagePreview },
})
defineEmits(['retry', 'close', 'closed', 'opened', 'change-log'])
const activeTab = defineModel('activeTab', { type: String, default: 'images' })
const imageRecord = ref(null)
const imageVisible = ref(false)
const faceRecords = computed(() => { const record = latestEnrollmentRecord(props.detail?.records?.filter(record => record.feature === 'face')); return record ? [record] : [] })
const fingerSlots = computed(() => fingerprintSlots(props.detail?.records))
const fingerPreview = useWsqPreviews(() => fingerSlots.value.map(slot => slot.record?.imageUrl))
const displayedFingerSlots = computed(() => fingerSlots.value.map(slot => ({ ...slot, ...fingerPreview(slot.record) })))
function changeOperationLabel(operation) {
  return operation ? applicantText(`changeOperations.${operation}`, {}, operation) : '—'
}

function emptyImageLabel(feature, finger) {
  return applicantText('image.withStatus', {
    image: enrollmentImageDescription(props.detail.userId, feature, finger),
    status: applicantText('image.noEnrollment'),
  })
}

watch([visible, () => props.detail], () => {
  imageVisible.value = false
  imageRecord.value = null
})
function openImage(record) { imageRecord.value = record; imageVisible.value = true }
</script>
<template>
  <el-drawer v-model="visible" :title="applicantText('detail.title')" size="min(1100px, 100vw)" class="applicant-drawer detail-drawer"
    @close="$emit('close')" @closed="$emit('closed')" @opened="$emit('opened')">
    <div v-loading="loading" class="applicant-detail" :aria-busy="loading">
      <div v-if="error" class="detail-failure"><el-alert :title="error" type="error" :closable="false" /><el-button @click="$emit('retry')">{{ t('common.retry') }}</el-button></div>
      <template v-else-if="detail">
        <el-descriptions :column="3" border class="applicant-summary">
          <el-descriptions-item :label="applicantText('fields.userId')"><span class="applicant-id">{{ detail.userId }}</span></el-descriptions-item>
          <el-descriptions-item :label="applicantText('fields.enrolledAt')">{{ formatTime(detail.enrolledAt) }}</el-descriptions-item>
          <el-descriptions-item :label="applicantText('fields.updatedAt')">{{ formatTime(detail.updatedAt) }}</el-descriptions-item>
        </el-descriptions>
        <el-tabs v-model="activeTab" class="applicant-detail-tabs">
          <el-tab-pane :label="applicantText('detail.images')" name="images">
        <div class="current-images">
        <section class="biometric-group" data-modality="face">
          <h2>{{ modalityLabel('face') }}</h2>
          <div v-if="faceRecords.length" class="face-records">
            <article v-for="record in faceRecords" :key="record.userId" class="image-record">
              <EnrollmentImage :record="record" @open="openImage" />
            </article>
          </div>
          <div v-else class="face-records"><article class="image-record"><div class="enrollment-placeholder face-placeholder" role="img" :aria-label="emptyImageLabel('face')">—</div></article></div>
        </section>
        <section class="biometric-group" data-modality="finger">
          <h2>{{ modalityLabel('finger') }}</h2>
            <div v-for="hand in FINGER_HANDS" :key="hand" class="hand-group"><h3>{{ t(`applicants.hands.${hand}`) }}</h3>
              <div class="finger-grid">
                <article v-for="slot in displayedFingerSlots.filter(item => item.hand === hand)" :key="slot.key" class="finger-slot" :class="{ 'is-empty': !slot.record }" :data-finger="slot.key">
                  <h4>{{ fingerLabel(slot.key, 'shortLabel') }}</h4>
                  <EnrollmentImage v-if="slot.record" :record="slot.record" :loading="slot.loading" @open="openImage" />
                  <div v-else class="enrollment-placeholder finger-placeholder" role="img" :aria-label="emptyImageLabel('finger', fingerLabel(slot.key))">—</div>
                </article>
              </div>
            </div>
        </section>
        </div>
          </el-tab-pane>
          <el-tab-pane :label="applicantText('detail.changes')" name="changes">
            <el-table :data="detail.changes ?? []" class="enrollment-changes" :empty-text="applicantText('detail.noChanges')" border>
              <el-table-column :label="logText('columns.modality')" min-width="88" show-overflow-tooltip>
                <template #default="{ row }">{{ modalityLabel(row.feature) }}</template>
              </el-table-column>
              <el-table-column :label="applicantText('changeColumns.operation')" min-width="104" show-overflow-tooltip>
                <template #default="{ row }">{{ changeOperationLabel(row.operation) }}</template>
              </el-table-column>
              <el-table-column :label="applicantText('changeColumns.effectiveAt')" min-width="168" show-overflow-tooltip><template #default="{ row }">{{ formatTime(row.effectiveAt) }}</template></el-table-column>
              <el-table-column :label="applicantText('fields.operations')" width="116" fixed="right"><template #default="{ row }"><el-button v-if="row.requestId" link type="primary" @click="$emit('change-log', row)">{{ applicantText('detail.viewLog') }}</el-button><span v-else>—</span></template></el-table-column>
            </el-table>
          </el-tab-pane>
        </el-tabs>
      </template>
      <el-skeleton v-else-if="loading" :rows="5" animated />
    </div>
  </el-drawer>
  <el-dialog
    v-model="imageVisible"
    :title="applicantText('image.title')"
    :width="imagePreview.width"
    :style="{ '--preview-image-max-height': `${imagePreview.maxImageHeight}px` }"
    class="enrollment-preview"
    align-center
    append-to-body
  >
    <template v-if="imageRecord">
      <EnrollmentImage :record="imageRecord" large :show-quality="false" />
      <el-descriptions :column="1" border class="image-metadata">
        <el-descriptions-item :label="applicantText('fields.userId')">{{ imageRecord.userId }}</el-descriptions-item>
        <el-descriptions-item :label="applicantText('image.quality')"><span class="preview-quality"><span class="quality-value">{{ Number.isFinite(imageRecord.qualityScore) ? imageRecord.qualityScore : '—' }}</span><span v-if="!Number.isFinite(imageRecord.qualityScore)" class="quality-note">{{ applicantText('image.notProvided') }}</span></span></el-descriptions-item>
        <el-descriptions-item :label="applicantText('image.updatedAt')">{{ formatTime(imageRecord.updatedAt) }}</el-descriptions-item>
        <el-descriptions-item v-if="imageRecord.feature === 'finger'" :label="applicantText('image.fingerPosition')">{{ fingerLabel(imageRecord.fingerPosition) }}</el-descriptions-item>
      </el-descriptions>
    </template>
    <template v-if="imageRecord?.feature === 'face'" #footer>
      <el-button @click="imageVisible = false">{{ t('common.closePreview') }}</el-button>
    </template>
  </el-dialog>
</template>
<style scoped>
:global(.applicant-drawer) { height: 100dvh; background: #f0f3f8; }
:global(.applicant-drawer .el-drawer__header) { flex-shrink: 0; background: #fff; }
:global(.applicant-drawer.detail-drawer .el-drawer__body) { padding: 0; overflow-y: auto; overscroll-behavior: contain; }
.applicant-detail { min-height: 240px; padding: 18px 20px 24px; background: #fff; }
.applicant-detail-tabs { margin-top: 16px; }
.applicant-summary :deep(.el-descriptions__label) { white-space: nowrap; }
.applicant-summary:lang(fr) :deep(.el-descriptions__label) { white-space: normal; }
.current-images { --finger-preview-height: 110px; --face-preview-height: 250px; display: grid; grid-template-columns: 190px minmax(0,1fr); gap: 20px; }
.applicant-id { font-family: ui-monospace,SFMono-Regular,Consolas,monospace; overflow-wrap: anywhere; }
.biometric-group { min-width: 0; margin-top: 12px; }
.biometric-group h2 { margin: 0 0 12px; font-size: 16px; }
.biometric-group[data-modality="face"] { display: grid; grid-template-rows: auto 1fr; }
.face-records { display: grid; align-content: center; gap: 12px; }
.image-record,.finger-slot { min-width: 0; padding: 8px; border: 1px solid var(--abis-border); border-radius: 8px; background: #fff; }
.finger-slot.is-empty { border-style: dashed; background: #fbfcfe; }
p { overflow-wrap: anywhere; }
.hand-group h3 { margin: 12px 0 8px; font-size: 13px; }
.finger-grid { display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: 8px; }
.finger-slot h4 { margin: 0 0 8px; font-size: 12px; overflow-wrap: anywhere; }
.finger-slot :deep(.enrollment-image),.finger-placeholder { height: var(--finger-preview-height); }
.face-records :deep(.enrollment-image),.face-placeholder { height: var(--face-preview-height); }
.enrollment-placeholder { display: grid; place-items: center; width: 100%; border: 1px dashed #d4deeb; border-radius: 7px; background: #f7f9fc; color: var(--abis-muted); font-size: 13px; }
.detail-failure { display: grid; gap: 16px; justify-items: start; }
.image-metadata { margin-top: 18px; flex-shrink: 0; }
.preview-quality { display: inline-flex; align-items: baseline; gap: 6px; }
.preview-quality .quality-value { font-weight: 600; font-variant-numeric: tabular-nums; }
.preview-quality .quality-note { color: var(--abis-muted); font-size: 12px; }
:global(.enrollment-preview) { display: flex; flex-direction: column; max-width: calc(100% - 32px); max-height: calc(100dvh - 32px); margin-block: 16px; }
:global(.enrollment-preview .el-dialog__header), :global(.enrollment-preview .el-dialog__footer) { flex-shrink: 0; }
:global(.enrollment-preview .el-dialog__body) { display: flex; flex-direction: column; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
:global(.enrollment-preview .large) { height: min(55dvh, var(--preview-image-max-height)); min-height: min(120px, var(--preview-image-max-height)); flex-shrink: 1; }
@media(min-width:1101px) and (min-height:821px) {
  .current-images { --finger-preview-height: 170px; }
}
@media(max-width:1000px) {
  .applicant-summary :deep(tr) { display: grid; grid-template-columns: 135px minmax(0,1fr); }
  .applicant-summary :deep(.el-descriptions__cell) { min-width: 0; }
  .current-images { grid-template-columns: 160px minmax(0,1fr); gap: 16px; }
  .finger-grid { grid-template-columns: repeat(3,minmax(0,1fr)); }
}
@media(max-width:700px) {
  .current-images { --face-preview-height: 96px; grid-template-columns: minmax(0,1fr); gap: 8px; }
  .biometric-group { margin-top: 0; }
  .biometric-group h2 { margin-bottom: 8px; }
  .hand-group h3 { margin: 8px 0 6px; }
  .finger-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .face-records { grid-template-columns: minmax(0,168px); justify-content: center; }
}
</style>
