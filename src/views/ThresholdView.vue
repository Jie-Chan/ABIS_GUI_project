<script setup>
import { h, ref, shallowRef, onMounted, onBeforeUnmount, computed, nextTick } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { ElMessage } from 'element-plus'
import api from '@/api'
import { useAuthStore } from '@/stores/auth'
import { buildConfirmationMessage, confirmWithCancelFocus } from '@/utils/confirmation'
import { t } from '@/locales'
import {
  THRESHOLD_MIN,
  THRESHOLD_MAX,
  THRESHOLD_KEYS,
  DEFAULT_THRESHOLDS,
  allowsBelowLowerBound,
} from '@/constants/threshold'

const auth = useAuthStore()
const thresholdText = (key, variables) => t(`common.thresholds.${key}`, variables)
const thresholdLabel = key => thresholdText(`fields.${key}`)
const loading = ref(false)
const saving = ref(false)
const confirming = ref(false)
const loadFailure = shallowRef(null)
const error = computed(() => loadFailure.value
  ? t('errors.thresholds.load', { reason: loadFailure.value.message || '' }).trim()
  : '')
const saveFailure = shallowRef(null)
const recoveryRequired = ref(false)
const hasLoaded = ref(false)
const saveFeedback = computed(() => {
  if (recoveryRequired.value) return t('errors.keys.THRESHOLD_READBACK_FAILED')
  return saveFailure.value ? saveFailure.value.message || t('errors.thresholds.save') : ''
})

const form = ref({ face: null, finger: null })
const origin = ref({ face: null, finger: null })

const dirty = computed(() => hasLoaded.value && THRESHOLD_KEYS.some(({ key }) => form.value[key] !== origin.value[key]))
const busy = computed(() => loading.value || saving.value || confirming.value)
const writeBlocked = computed(() => busy.value || recoveryRequired.value || !hasLoaded.value)
const fields = computed(() => THRESHOLD_KEYS.map(field => ({
  ...field,
  label: thresholdLabel(field.key),
  feedback: hasLoaded.value ? validationMessage(form.value[field.key], field.protocolLowerBound) : '',
})))
const valid = computed(() => fields.value.every(field => !field.feedback))

// InputNumber 将额外属性放在外层，范围说明和错误关联到实际输入框。
function syncInputAccessibility(el, { value }) {
  const input = el.querySelector('input')
  if (!input) return
  input.setAttribute('aria-disabled', String(value.disabled))
  input.setAttribute('aria-invalid', String(value.invalid))
  input.setAttribute('aria-describedby', value.description)
}
const vSyncInputAccessibility = { mounted: syncInputAccessibility, updated: syncInputAccessibility }

async function confirmDiscard() {
  confirming.value = true
  try {
    await confirmWithCancelFocus(
      buildConfirmationMessage(thresholdText('confirmDiscard'), [thresholdText('discardEffect')]),
      t('common.discardChanges.title'),
      {
        type: 'warning',
        confirmButtonText: t('common.discardChanges.discard'),
        cancelButtonText: t('common.discardChanges.keepEditing'),
      },
    )
    return true
  } catch { return false }
  finally { confirming.value = false }
}

onBeforeRouteLeave(async () => {
  // 注销或认证失效后应正常进入登录页。
  if (!auth.isLoggedIn) return true
  if (busy.value) {
    ElMessage.warning(thresholdText('waitBeforeLeaving'))
    return false
  }
  if (recoveryRequired.value) return true
  return !dirty.value || await confirmDiscard()
})

function beforeUnload(event) {
  if (recoveryRequired.value || (!dirty.value && !saving.value)) return
  event.preventDefault()
  event.returnValue = ''
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

function validationMessage(value, min) {
  if (value == null || value === '') return t('common.thresholds.required')
  if (!Number.isInteger(value) || value > THRESHOLD_MAX) {
    return t('common.thresholds.invalidRange', { min, max: THRESHOLD_MAX })
  }
  if (!allowsBelowLowerBound(value, min)) return t('common.thresholds.belowMinimum', { value, min })
  return ''
}

async function load() {
  loading.value = true
  if (!recoveryRequired.value) loadFailure.value = null
  try {
    const result = await api.getThresholds()
    form.value = { ...result }
    origin.value = { ...result }
    hasLoaded.value = true
    recoveryRequired.value = false
    loadFailure.value = null
  } catch (e) {
    loadFailure.value = e
  } finally {
    loading.value = false
  }
}

async function saveThresholds(event) {
  if (writeBlocked.value || !dirty.value || !valid.value) return
  const trigger = event.currentTarget
  const payload = { ...form.value }
  const changes = THRESHOLD_KEYS.filter(({ key }) => payload[key] !== origin.value[key])

  let confirmed = false
  confirming.value = true
  try {
    await confirmWithCancelFocus(
      h('div', { class: 'confirmation-details' }, changes.map(({ key }) => h('p', thresholdText('change', {
        label: thresholdLabel(key), before: origin.value[key], after: payload[key],
      })))),
      thresholdText('confirmSave'),
      { type: 'warning', confirmButtonText: t('common.actions.save'), cancelButtonText: t('common.actions.cancel') },
    )
    confirmed = true
  } catch {
    // 保留未提交的修改。
  } finally {
    confirming.value = false
  }
  if (!confirmed) {
    await nextTick()
    trigger?.focus({ preventScroll: true })
    return
  }

  saveFailure.value = null
  saving.value = true
  try {
    const result = await api.updateThresholds(payload)
    if (!THRESHOLD_KEYS.every(({ key }) => Number.isInteger(result?.[key]))) {
      recoveryRequired.value = true
      return
    }
    form.value = { ...result }
    origin.value = { ...result }
    loadFailure.value = null
    ElMessage.success(thresholdText('saved'))
  } catch (e) {
    if (e.code === 'THRESHOLD_READBACK_FAILED') {
      recoveryRequired.value = true
    } else {
      saveFailure.value = e
    }
  } finally {
    saving.value = false
  }
}

function handleReset() {
  if (writeBlocked.value) return
  saveFailure.value = null
  form.value = { ...DEFAULT_THRESHOLDS }
}

onMounted(load)
</script>

<template>
  <div class="threshold-page">
    <el-card v-loading="loading">
      <template #header>
        <h1 class="threshold-title">{{ t('common.pageTitle.routes.threshold') }}</h1>
      </template>
      <el-alert
        v-if="error"
        :title="error"
        type="error"
        :closable="false"
        style="margin-bottom: 12px"
      />

      <el-form label-position="top" class="threshold-form">
        <div class="threshold-fields">
          <el-form-item v-for="k in fields" :key="k.key" :label="k.label" class="threshold-field" :class="{ 'is-error': k.feedback }">
            <el-input-number
              v-model="form[k.key]"
              v-sync-input-accessibility="{
                disabled: writeBlocked,
                invalid: !!k.feedback,
                description: k.feedback ? `threshold-${k.key}-range threshold-${k.key}-error` : `threshold-${k.key}-range`,
              }"
              :min="THRESHOLD_MIN"
              :max="THRESHOLD_MAX"
              :step="1"
              step-strictly
              :disabled="writeBlocked"
            />
            <span :id="`threshold-${k.key}-range`" class="bound">{{ t('common.thresholds.range', { min: k.protocolLowerBound, max: THRESHOLD_MAX }) }}</span>
            <span v-if="k.feedback" :id="`threshold-${k.key}-error`" class="field-error" role="alert">{{ k.feedback }}</span>
          </el-form-item>
        </div>

        <p class="threshold-rule">{{ thresholdText('priority') }}</p>

        <el-alert v-if="saveFeedback" :title="saveFeedback" :type="recoveryRequired ? 'warning' : 'error'" :closable="false" class="threshold-save-feedback" />
        <el-form-item class="threshold-actions">
          <el-button type="primary" :loading="saving" :disabled="writeBlocked || !dirty || !valid" @click="saveThresholds">{{ thresholdText('saveChanges') }}</el-button>
          <el-button :disabled="writeBlocked" @click="handleReset">{{ thresholdText('fillDefaults') }}</el-button>
          <span v-if="recoveryRequired" class="edit-state" role="status">{{ t('errors.thresholds.pending') }}</span>
          <span v-else-if="dirty" class="edit-state" role="status">{{ thresholdText('unsaved') }}</span>
        </el-form-item>
      </el-form>
    </el-card>
  </div>
</template>

<style scoped>
.threshold-page { width: 100%; }
.threshold-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 24px; }
.threshold-page > :deep(.el-card > .el-card__header) { padding: 14px 20px 0; border-bottom: 0; }
.threshold-page > :deep(.el-card > .el-card__body) { padding: 20px; }
.threshold-form { width: 100%; }
.threshold-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px; }
.threshold-field { padding: 22px; margin: 0; background: #f7f9fc; border: 1px solid var(--abis-border); border-radius: 8px; }
.threshold-field :deep(.el-form-item__label) { margin-bottom: 18px; color: #3f526e; font-size: 13px; }
.threshold-field :deep(.el-form-item__content) { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
.threshold-field :deep(.el-input-number) { width: 180px; max-width: 100%; }
.threshold-field :deep(.el-input__inner) { font-size: 20px; font-weight: 600; }
.threshold-field :deep(.el-input__wrapper) { height: 44px; }
.field-error { color: var(--el-color-danger); font-size: 12px; line-height: 1.7; }
.bound { color: var(--abis-muted); font-size: 13px; }
.edit-state { margin-left: 12px; color: var(--el-color-warning); font-size: 13px; }
.threshold-actions :deep(.el-form-item__content) { gap: 8px 0; }
.threshold-actions { margin-bottom: 0; }
.threshold-save-feedback { margin-bottom: 12px; }
.threshold-rule { margin: 12px 0 16px; color: var(--abis-muted); font-size: 13px; line-height: 1.8; }
@media (max-width: 900px) { .threshold-fields { grid-template-columns: 1fr; } }
@media (max-width: 767px) {
  .threshold-page > :deep(.el-card > .el-card__header), .threshold-page > :deep(.el-card > .el-card__body) { padding-inline: 16px; }
}
</style>
