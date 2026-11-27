<script setup>
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import api from '@/api'
import { useAuthStore } from '@/stores/auth'
import { buildConfirmationMessage } from '@/utils/confirmation'
import { optionalAccountText } from '@/utils/account'
import { focusFirstInvalidField } from '@/utils/form'
import { t } from '@/locales'

const visible = defineModel({ type: Boolean, default: false })
defineEmits(['closed'])
const auth = useAuthStore()
const router = useRouter()
const profileText = key => t(`accounts.profile.${key}`)
const field = key => t(`accounts.fields.${key}`)
const account = computed(() => auth.account || {})
const roleLabel = computed(() => t(`audits.roles.${account.value.role}`, {}, t('common.navigation.roleUnknown')))
const activeTab = ref('details')
const loading = ref(false)
const saving = ref(false)
const confirming = ref(false)
const busy = computed(() => saving.value || confirming.value)
const loadFailure = shallowRef(null)
const loadError = computed(() => loadFailure.value ? loadFailure.value.message || profileText('loadFailed') : '')
const submitFailure = shallowRef(null)
const submitError = computed(() => submitFailure.value ? submitFailure.value.message || t('errors.forms.password') : '')
const formRef = ref(null)
const oldPasswordInput = ref(null)
const oldPasswordRejected = ref(false)
const oldPasswordError = computed(() => oldPasswordRejected.value ? t('errors.operations.changePassword.INVALID_CREDENTIALS') : '')
const oldPasswordInvalid = computed(() => formRef.value?.getField('oldPassword')?.validateState === 'error')
const confirmPasswordInvalid = computed(() => formRef.value?.getField('confirmPassword')?.validateState === 'error')
const minimumPasswordLength = 7
const passwordRequirement = computed(() => t('common.validation.passwordMinLength', { min: minimumPasswordLength }))
const newPasswordError = ref('')
const emptyPassword = () => ({ oldPassword: '', newPassword: '', confirmPassword: '' })
const password = ref(emptyPassword())
const rules = {
  oldPassword: [{ required: true, message: () => t('common.validation.oldPasswordRequired'), trigger: 'blur' }],
  newPassword: [
    { required: true, message: () => t('common.validation.newPasswordRequired'), trigger: 'blur' },
    { min: minimumPasswordLength, message: () => passwordRequirement.value, trigger: ['blur', 'change'] },
    {
      validator: (_, value, done) => done(value && value === password.value.oldPassword ? new Error(t('common.validation.passwordSameAsCurrent')) : undefined),
      trigger: 'blur',
    },
  ],
  confirmPassword: [
    { required: true, message: () => t('common.validation.confirmPasswordRequired'), trigger: 'blur' },
    {
      validator: (_, value, done) => done(value && value !== password.value.newPassword ? new Error(t('common.validation.passwordMismatch')) : undefined),
      trigger: 'blur',
    },
  ],
}

function clearPassword() {
  password.value = emptyPassword()
  submitFailure.value = null
  oldPasswordRejected.value = false
  newPasswordError.value = ''
}

function handlePasswordValidation(prop, valid, message) {
  if (prop === 'newPassword') newPasswordError.value = valid ? '' : message || ''
}

watch(visible, async open => {
  clearPassword()
  if (open) activeTab.value = 'details'
  await nextTick()
  formRef.value?.clearValidate()
  if (!open) return
  loadFailure.value = null
  loading.value = true
  try { await auth.refreshAccount() }
  catch (error) { loadFailure.value = error }
  finally { loading.value = false }
})
watch(activeTab, async () => {
  clearPassword()
  await nextTick()
  formRef.value?.clearValidate()
})
onBeforeUnmount(clearPassword)

async function savePassword() {
  if (activeTab.value !== 'password' || busy.value || loading.value || !auth.isLoggedIn || account.value.identityPending) return
  submitFailure.value = null
  oldPasswordRejected.value = false
  confirming.value = true
  if (!await formRef.value?.validate().catch(() => false)) {
    confirming.value = false
    await focusFirstInvalidField(formRef.value)
    return
  }
  try {
    await ElMessageBox.confirm(
      buildConfirmationMessage(profileText('confirmChange'), [profileText('relogin')]),
      t('common.confirmationTitle'),
      {
        type: 'warning',
        confirmButtonText: t('common.actions.confirm'),
        cancelButtonText: t('common.actions.cancel'),
      },
    )
  } catch { return }
  finally { confirming.value = false }
  saving.value = true
  try {
    await api.changePassword({ oldPassword: password.value.oldPassword, newPassword: password.value.newPassword })
    auth.clearSession()
    clearPassword()
    visible.value = false
    await router.replace({ name: 'login' })
    ElMessage.success(profileText('changed'))
  } catch (error) {
    if (error?.code === 'INVALID_CREDENTIALS') oldPasswordRejected.value = true
    else submitFailure.value = error
  } finally { saving.value = false }
  if (oldPasswordRejected.value) {
    await nextTick()
    oldPasswordInput.value?.focus()
  }
}
</script>

<template>
  <el-dialog v-model="visible" class="personal-info-dialog" :title="t('common.navigation.profile')" width="560px" align-center
    :close-on-click-modal="!busy" :close-on-press-escape="!busy" :show-close="!busy" @closed="$emit('closed')">
    <el-alert v-if="loadError" :title="loadError" type="error" :closable="false" class="profile-error" />
    <el-tabs v-model="activeTab" class="profile-tabs">
    <el-tab-pane :label="profileText('details')" name="details" :disabled="busy">
    <div v-loading="loading" class="profile-content">
      <el-descriptions :column="1" class="profile-details">
        <el-descriptions-item :label="field('id')">{{ account.id ?? '-' }}</el-descriptions-item>
        <el-descriptions-item :label="field('username')">{{ account.username || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="field('displayName')">{{ account.displayName || '-' }}</el-descriptions-item>
        <el-descriptions-item :label="field('role')">{{ roleLabel }}</el-descriptions-item>
        <el-descriptions-item :label="field('phone')">{{ optionalAccountText(account.phone) }}</el-descriptions-item>
        <el-descriptions-item :label="field('email')">{{ optionalAccountText(account.email) }}</el-descriptions-item>
        <el-descriptions-item :label="field('remark')">{{ optionalAccountText(account.remark) }}</el-descriptions-item>
      </el-descriptions>
    </div>
    </el-tab-pane>
    <el-tab-pane :label="profileText('changePassword')" name="password">
    <section class="password-section" :aria-label="profileText('changePassword')">

      <el-alert v-if="submitError" :title="submitError" type="error" :closable="false" class="profile-error" />
      <el-form ref="formRef" :model="password" :rules="rules" label-position="top" :disabled="busy || loading || account.identityPending" @validate="handlePasswordValidation" @submit.prevent="savePassword">
        <el-form-item :label="profileText('oldPassword')" prop="oldPassword" :error="oldPasswordError">
          <el-input
            ref="oldPasswordInput"
            v-model="password.oldPassword"
            type="password"
            show-password
            :placeholder="t('common.validation.oldPasswordRequired')"
            autocomplete="current-password"
            :validate-event="!oldPasswordRejected"
            :aria-invalid="oldPasswordInvalid || undefined"
            :aria-describedby="oldPasswordInvalid ? 'old-password-error' : undefined"
            @input="oldPasswordRejected = false"
          />
          <template #error="{ error }">
            <span id="old-password-error" class="el-form-item__error" role="alert">{{ error }}</span>
          </template>
        </el-form-item>
        <el-form-item :label="profileText('newPassword')" prop="newPassword" :show-message="false">
          <el-input v-model="password.newPassword" type="password" show-password :placeholder="t('common.validation.newPasswordRequired')" autocomplete="new-password" aria-describedby="new-password-requirement" />
          <p id="new-password-requirement" class="password-requirement" :class="{ 'is-error': newPasswordError }" :role="newPasswordError ? 'alert' : undefined">{{ newPasswordError || passwordRequirement }}</p>
        </el-form-item>
        <el-form-item :label="profileText('confirmPassword')" prop="confirmPassword">
          <el-input
            v-model="password.confirmPassword"
            type="password"
            show-password
            :placeholder="t('common.validation.confirmPasswordRequired')"
            autocomplete="new-password"
            :aria-invalid="confirmPasswordInvalid || undefined"
            :aria-describedby="confirmPasswordInvalid ? 'confirm-password-error' : undefined"
            @keyup.enter="savePassword"
          />
          <template #error="{ error }">
            <span id="confirm-password-error" class="el-form-item__error" role="alert">{{ error }}</span>
          </template>
        </el-form-item>
      </el-form>
      <p class="password-note">{{ profileText('relogin') }}</p>
    </section>
    </el-tab-pane>
    </el-tabs>
    <template #footer>
      <el-button :disabled="busy" @click="visible = false">{{ t('common.close') }}</el-button>
      <el-button v-if="activeTab === 'password'" type="primary" :loading="saving" :disabled="loading || account.identityPending" @click="savePassword">{{ profileText('savePassword') }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
:global(.personal-info-dialog) { display: flex; flex-direction: column; height: min(540px, 88dvh); }
:global(.personal-info-dialog .el-dialog__body) { flex: 1; min-height: 0; overflow-y: auto; }
:global(.personal-info-dialog .el-dialog__header), :global(.personal-info-dialog .el-dialog__footer) { flex-shrink: 0; }
.profile-details :deep(.el-descriptions__label) { display: inline-block; width: 90px; color: #65748c; }
.profile-details:lang(fr) :deep(.el-descriptions__label) { width: 140px; }
.profile-details :deep(.el-descriptions__content) { overflow-wrap: anywhere; white-space: pre-wrap; }
.profile-error { margin-bottom: 16px; }
.password-section { padding-top: 4px; }
.password-section h3 { margin: 0 0 18px; font-size: 15px; }
.password-section :deep(.el-form-item) { margin-bottom: 20px; }
.password-section :deep(.el-form-item__label) { font-size: 13px; }
.password-section :deep(.el-input__wrapper) { min-height: 40px; }
.password-note { margin: 0; color: #718096; font-size: 12px; line-height: 1.7; }
.password-requirement { margin: 5px 0 0; color: #718096; font-size: 12px; line-height: 1.7; }
.password-requirement.is-error { color: var(--el-color-danger); }
</style>
