<script setup>
import { computed, onMounted, onBeforeUnmount, ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import api from '@/api'
import { useAuthStore } from '@/stores/auth'
import { useNavigationStore } from '@/stores/navigation'
import { ROLE, PERMISSION, canResetAccountPassword, canDeleteAccount, canChangeAccountRole, canToggleAccountEnabled } from '@/constants/roles'
import { buildConfirmationMessage, confirmWithCancelFocus } from '@/utils/confirmation'
import { OPTIONAL_ACCOUNT_FIELDS, optionalAccountFields } from '@/utils/account'
import { focusFirstInvalidField } from '@/utils/form'
import { useRecordsTable } from '@/composables/useRecordsTable'
import QueryPanel from '@/components/QueryPanel.vue'
import RecordsFooter from '@/components/RecordsFooter.vue'
import UiIcon from '@/components/UiIcon.vue'
import { locale, t } from '@/locales'
import { consoleDisplayConfig } from '@/utils/consoleDisplay'

const auth = useAuthStore()
const navigation = useNavigationStore()
const router = useRouter()
const accountText = (key, variables) => t(`accounts.${key}`, variables)
const field = key => accountText(`fields.${key}`)
const roleLabel = role => t(`audits.roles.${role}`, {}, role || accountText('status.unknown'))
const canManage = computed(() => auth.hasPermission(PERMISSION.ACCOUNT_MANAGE))
const loading = ref(false)
const saving = ref(false)
const loadFailure = shallowRef(null)
const error = computed(() => loadFailure.value ? loadFailure.value.message || accountText('messages.loadFailed') : '')
const rows = ref([])
const { tableRef, tableMaxHeight } = useRecordsTable(rows)
const total = ref(0)
const query = ref({ page: 1, pageSize: navigation.getPageSize('accounts', consoleDisplayConfig.lists.accounts.defaultPageSize), keyword: '' })
const appliedQuery = ref(null)
let requestSequence = 0
onBeforeUnmount(() => { requestSequence++ })

const accountDialogRef = ref(null)
const dialogVisible = ref(false)
const dialogMode = ref('create')
const submittingForm = ref(false)
const confirmingDiscard = ref(false)
const formBusy = computed(() => submittingForm.value || saving.value)
const submitFailure = shallowRef(null)
const submitError = computed(() => submitFailure.value ? submitFailure.value.message || t('errors.forms.account') : '')
const emptyForm = () => ({ id: null, username: '', displayName: '', role: ROLE.OPERATOR, ...optionalAccountFields(undefined, { emptyValue: '' }) })
const initialForm = shallowRef(emptyForm())
const form = ref({ ...initialForm.value })
const editableFields = ['username', 'displayName', 'role', ...OPTIONAL_ACCOUNT_FIELDS]
const hasUnsavedChanges = computed(() => editableFields.some(field => form.value[field] !== initialForm.value[field]))
const editTarget = ref(null)
const canEditRole = computed(() => dialogMode.value === 'create' || canChangeAccountRole(auth.role, editTarget.value?.role, auth.account?.id, editTarget.value?.id))
const accountFormRef = ref(null)
const formRules = {
  username: [{ required: true, whitespace: true, message: () => t('common.validation.usernameRequired'), trigger: 'blur' }],
  displayName: [{ required: true, whitespace: true, message: () => t('common.validation.displayNameRequired'), trigger: 'blur' }],
  role: [{ required: true, type: 'enum', enum: [ROLE.ADMIN, ROLE.OPERATOR], message: () => t('common.validation.roleRequired'), trigger: 'change' }],
  email: [{
    validator: (_, value, done) => {
      const text = value?.trim()
      const valid = !text || text === '-' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)
      done(valid ? undefined : new Error(t('common.validation.emailInvalid')))
    },
    trigger: 'blur',
  }],
}
const roleOptions = computed(() => [ROLE.ADMIN, ROLE.OPERATOR].map(value => ({ value, label: roleLabel(value) })))
const credentialVisible = ref(false)
const credential = ref({ title: '', username: '', password: '' })

async function load(params) {
  const snapshot = { ...(params || query.value) }
  const requestId = ++requestSequence
  loading.value = true
  loadFailure.value = null
  try {
    const result = await api.listAccounts(snapshot)
    if (requestId !== requestSequence) return
    rows.value = result.items
    total.value = result.total
    appliedQuery.value = snapshot
    query.value.page = snapshot.page
    query.value.pageSize = snapshot.pageSize
    navigation.setPageSize('accounts', snapshot.pageSize)
    return result
  } catch (e) {
    if (requestId !== requestSequence) return
    rows.value = []
    total.value = 0
    loadFailure.value = e
  } finally {
    if (requestId === requestSequence) loading.value = false
  }
}

function search() {
  return load({ ...query.value, page: 1 })
}

function resetQuery() {
  query.value.keyword = ''
  return search()
}

function changePage(page) {
  if (appliedQuery.value && page !== appliedQuery.value.page) return load({ ...appliedQuery.value, page })
}

function changePageSize(pageSize) {
  return load({ ...(appliedQuery.value || query.value), page: 1, pageSize })
}

async function reloadAfterWrite() {
  const snapshot = { ...(appliedQuery.value || query.value) }
  const result = await load(snapshot)
  if (result && !result.items.length && result.total > 0 && snapshot.page > 1) {
    await load({ ...snapshot, page: Math.ceil(result.total / snapshot.pageSize) })
  }
}

function resetForm(values = emptyForm()) {
  submitFailure.value = null
  initialForm.value = values
  form.value = { ...values }
}

function openCreate() {
  if (!canManage.value) return
  dialogMode.value = 'create'
  editTarget.value = null
  resetForm()
  dialogVisible.value = true
}

function openEdit(row) {
  if (!canManage.value) return
  dialogMode.value = 'edit'
  editTarget.value = { id: row.id, role: row.role }
  resetForm({ ...row, ...optionalAccountFields(row, { emptyValue: '' }) })
  dialogVisible.value = true
}

async function beforeAccountFormClose(done) {
  if (formBusy.value || confirmingDiscard.value) return
  if (!hasUnsavedChanges.value) {
    done()
    return
  }
  confirmingDiscard.value = true
  try {
    await confirmWithCancelFocus(
      buildConfirmationMessage(t('common.discardChanges.accountQuestion')),
      t('common.discardChanges.title'),
      {
        type: 'warning',
        confirmButtonText: t('common.discardChanges.discard'),
        cancelButtonText: t('common.discardChanges.keepEditing'),
      },
    )
    done()
  } catch {
    // Keep the edited values when the confirmation is dismissed.
  } finally {
    confirmingDiscard.value = false
  }
}

async function confirmAction(message, { focusCancel = false, ...options } = {}) {
  const confirm = focusCancel ? confirmWithCancelFocus : ElMessageBox.confirm
  try {
    await confirm(typeof message === 'string' ? buildConfirmationMessage(message) : message, t('common.confirmationTitle'), {
      type: 'warning',
      confirmButtonText: t('common.actions.confirm'),
      cancelButtonText: t('common.actions.cancel'),
      ...options,
    })
    return true
  } catch {
    return false
  }
}

function showCredential(title, username, result) {
  const password = ['initialPassword', 'temporaryPassword', 'newPassword', 'password']
    .map(key => result?.[key]).find(value => typeof value === 'string' && value.length > 0) || ''
  credential.value = { title, username, password }
  credentialVisible.value = true
}

function clearCredential() {
  credential.value = { title: '', username: '', password: '' }
}

const isSelf = row => auth.account?.id != null && String(row.id) === String(auth.account.id)
const canDelete = row => canDeleteAccount(auth.role, row.role, auth.account?.id, row.id)
const canReset = row => canResetAccountPassword(auth.role, row.role, auth.account?.id, row.id)
const canToggle = row => canToggleAccountEnabled(auth.role, row.role, auth.account?.id, row.id, row.enabled)
function toggleReason(row) {
  if (isSelf(row)) return accountText('messages.selfDisable')
  if (row.role === ROLE.ADMIN && row.enabled) return accountText('messages.adminDisable')
  return accountText('messages.unavailableAction')
}

async function leaveSession() {
  auth.clearSession()
  await router.replace({ name: 'login' })
}

async function handleSubmit() {
  if (!canManage.value || !dialogVisible.value || formBusy.value || confirmingDiscard.value) return
  submitFailure.value = null
  submittingForm.value = true
  try {
    if (!await accountFormRef.value?.validate().catch(() => false)) {
      await focusFirstInvalidField(accountFormRef.value)
      return
    }
    // 锁定的角色不随其他字段更新，避免覆盖服务端角色。
    const target = editTarget.value
    const mode = dialogMode.value
    if (mode === 'edit' && (!target || String(form.value.id) !== String(target.id))) {
      ElMessage.warning(accountText('messages.changed'))
      return
    }
    if (mode === 'edit' && !canEditRole.value && form.value.role !== target.role) {
      ElMessage.warning(accountText('errors.lockedRole'))
      return
    }
    const values = { ...form.value }
    const payload = { displayName: values.displayName.trim(), ...optionalAccountFields(values) }
    if (canEditRole.value) payload.role = values.role
    if (!await confirmAction(accountText('confirmation.save'))) return
    saving.value = true
    if (mode === 'create') {
      const username = values.username.trim()
      const result = await api.createAccount({ username, ...payload })
      dialogVisible.value = false
      ElMessage.success(accountText('messages.created'))
      showCredential('createdTitle', username, result)
    } else {
      await api.updateAccount(target.id, payload)
      dialogVisible.value = false
      ElMessage.success(accountText('messages.updated'))
      if (isSelf(target)) {
        try { await auth.refreshAccount() }
        catch { await leaveSession(); return }
      }
    }
    await reloadAfterWrite()
  } catch (e) {
    submitFailure.value = e
  } finally {
    saving.value = false
    submittingForm.value = false
  }
}

async function toggleEnabled(row) {
  if (!canToggle(row)) return
  const next = !row.enabled
  const action = next ? 'enable' : 'disable'
  const message = buildConfirmationMessage(accountText(`confirmation.${action}`, { username: row.username }), [
    accountText(`confirmation.${action}Effect`),
  ])
  if (!await confirmAction(message, next ? undefined : { confirmButtonText: accountText('actions.disableAccount'), focusCancel: true })) return
  saving.value = true
  try {
    await api.updateAccount(row.id, { enabled: next })
    ElMessage.success(accountText(next ? 'messages.enabled' : 'messages.disabled'))
    if (!next && isSelf(row)) { await leaveSession(); return }
    await reloadAfterWrite()
  } catch (e) {
    ElMessage.error(e.message || accountText('messages.actionFailed'))
  } finally {
    saving.value = false
  }
}

async function handleDelete(row) {
  if (!canDelete(row)) return
  const message = buildConfirmationMessage(accountText('confirmation.delete', { username: row.username }), [accountText('confirmation.deleteEffect')])
  if (!await confirmAction(message, { confirmButtonText: accountText('actions.deleteAccount'), confirmButtonType: 'danger', focusCancel: true })) return
  saving.value = true
  try {
    await api.deleteAccount(row.id)
    ElMessage.success(accountText('messages.deleted'))
    if (isSelf(row)) { await leaveSession(); return }
    await reloadAfterWrite()
  } catch (e) {
    ElMessage.error(e.message || accountText('messages.deleteFailed'))
  } finally {
    saving.value = false
  }
}

async function handleResetPassword(row) {
  if (!canReset(row)) return
  const message = buildConfirmationMessage(accountText('confirmation.resetPassword', { username: row.username }), [accountText('confirmation.resetPasswordEffect')])
  if (!await confirmAction(message, { confirmButtonText: accountText('actions.resetPassword'), focusCancel: true })) return
  saving.value = true
  try {
    const result = await api.resetPassword(row.id)
    ElMessage.success(accountText('messages.passwordReset'))
    showCredential('resetTitle', row.username, result)
    if (isSelf(row)) { auth.clearSession(); return }
    await reloadAfterWrite()
  } catch (e) {
    ElMessage.error(e.message || accountText('messages.resetFailed'))
  } finally {
    saving.value = false
  }
}

async function closeCredential() {
  clearCredential()
  if (!auth.isLoggedIn) await router.replace({ name: 'login' })
}

onMounted(load)
</script>

<template>
  <div class="records-page account-page">
    <el-card>
      <QueryPanel>
        <el-alert v-if="error" :title="error" type="error" :closable="false" class="query-error" />
        <el-form :inline="true" class="toolbar query-filters" @submit.prevent="search">
          <el-form-item :label="accountText('filters.keyword')" class="account-keyword">
            <el-input v-model="query.keyword" :placeholder="accountText('filters.placeholder')" clearable class="account-search" @clear="search" />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" native-type="submit" :loading="loading"><UiIcon name="search" :size="16" />{{ t('common.search') }}</el-button>
            <el-button @click="resetQuery">{{ t('common.reset') }}</el-button>
          </el-form-item>
          <el-form-item v-if="canManage" class="account-create-action">
            <el-button type="primary" :disabled="saving" @click="openCreate">{{ accountText('actions.create') }}</el-button>
          </el-form-item>
        </el-form>
      </QueryPanel>
      <el-table ref="tableRef" :max-height="tableMaxHeight" :data="rows" row-key="id" class="records-table" v-loading="loading" border scrollbar-always-on :scrollbar-tabindex="0" :empty-text="accountText(error ? 'messages.queryFailed' : 'messages.noResults')">
        <el-table-column prop="id" :label="field('id')" min-width="104" />
        <el-table-column prop="username" :label="field('username')" min-width="130" show-overflow-tooltip />
        <el-table-column prop="displayName" :label="field('displayName')" min-width="120" show-overflow-tooltip>
          <template #default="{ row }">{{ row.displayName || '—' }}</template>
        </el-table-column>
        <el-table-column :label="field('role')" width="125">
          <template #default="{ row }">{{ roleLabel(row.role) }}</template>
        </el-table-column>
        <el-table-column :label="field('enabled')" width="100">
          <template #default="{ row }"><el-tag :type="row.enabled ? 'success' : 'info'">{{ accountText(row.enabled ? 'status.enabled' : 'status.disabled') }}</el-tag></template>
        </el-table-column>
        <el-table-column :label="field('createdAt')" min-width="165">
          <template #default="{ row }">{{ row.createAt || row.createdAt || '—' }}</template>
        </el-table-column>
        <el-table-column :label="field('lastLoginAt')" min-width="165">
          <template #default="{ row }">{{ row.lastLoginAt || '—' }}</template>
        </el-table-column>
        <el-table-column :label="field('operations')" :width="canManage ? 220 : 130" fixed="right">
          <template #default="{ row }">
            <div class="account-row-actions">
              <el-button v-if="canManage" link type="primary" :disabled="saving || loading" @click="openEdit(row)">{{ accountText('actions.edit') }}</el-button>
              <el-tooltip v-if="canManage" :content="toggleReason(row)" :disabled="canToggle(row)" :trigger="['hover', 'focus', 'click']">
                <span class="status-action" :tabindex="canToggle(row) ? undefined : 0" :aria-label="canToggle(row) ? undefined : toggleReason(row)">
                  <el-button link type="primary" :class="{ 'account-status-locked': !canToggle(row) }" :disabled="saving || loading || !canToggle(row)" @click="toggleEnabled(row)">{{ accountText(row.enabled ? 'actions.disable' : 'actions.enable') }}</el-button>
                </span>
              </el-tooltip>
              <el-dropdown v-if="canReset(row) || canDelete(row)" trigger="click" :disabled="saving || loading" @command="command => command === 'reset' ? handleResetPassword(row) : handleDelete(row)">
                <el-button link type="primary" :disabled="saving || loading" :aria-label="accountText('actions.moreFor', { username: row.username })">{{ t('common.navigation.more') }}</el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item v-if="canReset(row)" command="reset">{{ accountText('actions.resetPassword') }}</el-dropdown-item>
                    <el-dropdown-item v-if="canDelete(row)" command="delete" class="account-delete-action" divided>{{ accountText('actions.delete') }}</el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
              <span v-if="!canManage && !canReset(row)" class="read-only">{{ accountText('status.readOnly') }}</span>
            </div>
          </template>
        </el-table-column>
      </el-table>
      <RecordsFooter :current-page="appliedQuery?.page || 1" :page-size="appliedQuery?.pageSize || query.pageSize" :total="total" @update:current-page="changePage" @update:page-size="changePageSize" />
    </el-card>

    <el-dialog ref="accountDialogRef" v-model="dialogVisible" :title="accountText(dialogMode === 'create' ? 'actions.create' : 'actions.editAccount')" width="460px"
      :before-close="beforeAccountFormClose" :close-on-click-modal="!formBusy && !hasUnsavedChanges"
      :show-close="!formBusy" :close-on-press-escape="!formBusy && !confirmingDiscard" @closed="resetForm()">
      <el-form ref="accountFormRef" :model="form" :rules="formRules" :label-width="locale === 'fr-FR' ? 'auto' : '90px'" :disabled="saving">
        <el-form-item :label="field('username')" prop="username"><el-input v-model="form.username" :disabled="dialogMode === 'edit'" /></el-form-item>
        <el-form-item :label="field('displayName')" prop="displayName"><el-input v-model="form.displayName" /></el-form-item>
        <el-form-item :label="field('role')" prop="role">
          <el-select v-model="form.role" :disabled="!canEditRole" style="width: 100%"><el-option v-for="o in roleOptions" :key="o.value" :label="o.label" :value="o.value" /></el-select>
          <span v-if="dialogMode === 'edit' && !canEditRole" class="role-hint">{{ accountText('form.roleLocked') }}</span>
        </el-form-item>
        <el-form-item :label="field('phone')" prop="phone"><el-input v-model="form.phone" type="tel" :placeholder="accountText('form.optional')" /></el-form-item>
        <el-form-item :label="field('email')" prop="email"><el-input v-model="form.email" :placeholder="accountText('form.optional')" /></el-form-item>
        <el-form-item :label="field('remark')" prop="remark"><el-input v-model="form.remark" type="textarea" :rows="3" :placeholder="accountText('form.optional')" /></el-form-item>
      </el-form>
      <el-alert v-if="submitError" :title="submitError" type="error" :closable="false" />
      <template #footer>
        <el-button :disabled="formBusy" @click="accountDialogRef?.handleClose()">{{ t('common.actions.cancel') }}</el-button>
        <el-button type="primary" :disabled="formBusy" :loading="saving" @click="handleSubmit">{{ t('common.actions.confirm') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="credentialVisible" :title="credential.title ? accountText(`credential.${credential.title}`) : ''" width="480px" :close-on-click-modal="false" @close="closeCredential">
      <p>{{ accountText('credential.account', { username: credential.username }) }}</p>
      <template v-if="credential.password">
        <p>{{ accountText('credential.keepSafe') }}</p>
        <el-input :model-value="credential.password" type="password" show-password readonly autocomplete="off" :aria-label="accountText('credential.password')" />
      </template>
      <el-alert v-else :title="accountText('credential.notReturned')" type="warning" :closable="false" />
      <template #footer><el-button type="primary" @click="credentialVisible = false">{{ t('common.close') }}</el-button></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.query-error { margin-bottom: 12px; }
.account-page :deep(.el-table td.el-table__cell) { padding-block: 10px; }
.account-row-actions { display: flex; align-items: center; gap: 12px; white-space: nowrap; }
.status-action { display: inline-flex; }
.status-action:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 3px; }
:global(.account-delete-action) { color: var(--el-color-danger) !important; }
.account-page .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.toolbar > .el-form-item { max-width: 100%; margin: 0; }
.toolbar > .account-create-action { margin-inline-start: auto; }
.account-search { width: 240px; max-width: 100%; }
.role-hint { color: #718096; font-size: 12px; line-height: 1.8; margin-top: 4px; }
.account-page .el-button.account-status-locked.is-disabled { color: var(--el-text-color-placeholder); }
@media (max-width: 767px) {
  .toolbar > .account-keyword, .account-search { width: 100%; }
  .account-page :deep(.el-table-fixed-column--right) { position: static !important; }
  .account-page :deep(.el-table-fixed-column--right::before) { display: none; }
}
</style>
