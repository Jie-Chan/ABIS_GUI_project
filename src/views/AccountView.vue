<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import api from '@/api'
import { useAuthStore } from '@/stores/auth'
import { useNavigationStore } from '@/stores/navigation'
import { ROLE, ROLE_LABEL, PERMISSION, canResetAccountPassword, canDeleteAccount, canChangeAccountRole, canToggleAccountEnabled } from '@/constants/roles'
import { buildConfirmationMessage } from '@/utils/confirmation'
import { optionalAccountFields } from '@/utils/account'
import { CONFIRM_TITLE } from '@/constants/nav'
import { useRecordsTable } from '@/composables/useRecordsTable'
import QueryPanel from '@/components/QueryPanel.vue'
import RecordsFooter from '@/components/RecordsFooter.vue'
import UiIcon from '@/components/UiIcon.vue'
import { t } from '@/locales'
import { consoleDisplayConfig } from '@/utils/consoleDisplay'

const auth = useAuthStore()
const navigation = useNavigationStore()
const router = useRouter()
const canManage = computed(() => auth.hasPermission(PERMISSION.ACCOUNT_MANAGE))
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const rows = ref([])
const { tableRef, tableMaxHeight } = useRecordsTable(rows)
const total = ref(0)
const query = ref({ page: 1, pageSize: navigation.getPageSize('accounts', consoleDisplayConfig.lists.accounts.defaultPageSize), keyword: '' })
const appliedQuery = ref(null)
let requestSequence = 0
onBeforeUnmount(() => { requestSequence++ })

const dialogVisible = ref(false)
const dialogMode = ref('create')
const emptyForm = () => ({ id: null, username: '', displayName: '', role: ROLE.OPERATOR, ...optionalAccountFields(undefined, { emptyValue: '' }) })
const form = ref(emptyForm())
const editTarget = ref(null)
const canEditRole = computed(() => dialogMode.value === 'create' || canChangeAccountRole(auth.role, editTarget.value?.role, auth.account?.id, editTarget.value?.id))
const accountFormRef = ref(null)
const formRules = {
  username: [{ required: true, whitespace: true, message: '请输入用户名', trigger: 'blur' }],
  displayName: [{ required: true, whitespace: true, message: '请输入姓名', trigger: 'blur' }],
  role: [{ required: true, type: 'enum', enum: [ROLE.ADMIN, ROLE.OPERATOR], message: '请选择角色', trigger: 'change' }],
  email: [{ validator: (_, value, done) => { const text = value?.trim(); done(!text || text === '-' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? undefined : new Error('请输入有效的邮箱地址')) }, trigger: 'blur' }],
}
const roleOptions = [ROLE.ADMIN, ROLE.OPERATOR].map(value => ({ value, label: ROLE_LABEL[value] }))
const credentialVisible = ref(false)
const credential = ref({ title: '', username: '', password: '' })

async function load(params) {
  const snapshot = { ...(params || query.value) }
  const requestId = ++requestSequence
  loading.value = true
  error.value = ''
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
    error.value = e.message || '读取账户列表失败'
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

function openCreate() {
  if (!canManage.value) return
  dialogMode.value = 'create'
  editTarget.value = null
  form.value = emptyForm()
  dialogVisible.value = true
}

function openEdit(row) {
  if (!canManage.value) return
  dialogMode.value = 'edit'
  editTarget.value = { id: row.id, role: row.role }
  form.value = { ...row, ...optionalAccountFields(row, { emptyValue: '' }) }
  dialogVisible.value = true
}

async function confirmAction(message, options = {}) {
  try {
    await ElMessageBox.confirm(typeof message === 'string' ? buildConfirmationMessage(message) : message, CONFIRM_TITLE, { type: 'warning', ...options })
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
  if (isSelf(row)) return '不能禁用本人账户'
  if (row.role === ROLE.ADMIN && row.enabled) return '不能禁用管理员账户'
  return '账户身份或权限信息不完整，暂不可操作'
}

async function leaveSession() {
  auth.clearSession()
  await router.replace({ name: 'login' })
}

async function handleSubmit() {
  if (!canManage.value) return
  if (!form.value.username.trim() || !form.value.displayName.trim() || ![ROLE.ADMIN, ROLE.OPERATOR].includes(form.value.role)) {
    accountFormRef.value?.validate().catch(() => {})
    ElMessage.warning('请填写用户名、姓名并选择角色')
    return
  }
  if (!await accountFormRef.value?.validate().catch(() => false)) return
  // Check the original target, not the editable form role. Locked roles are
  // omitted entirely so saving other details cannot overwrite a server role.
  const target = editTarget.value
  const mode = dialogMode.value
  if (mode === 'edit' && (!target || String(form.value.id) !== String(target.id))) {
    ElMessage.warning('账户信息已变化，请关闭后重新编辑')
    return
  }
  if (mode === 'edit' && !canEditRole.value && form.value.role !== target.role) {
    ElMessage.warning('不能修改本人或管理员账户的角色')
    return
  }
  const values = { ...form.value }
  const payload = { displayName: values.displayName.trim(), ...optionalAccountFields(values) }
  if (canEditRole.value) payload.role = values.role
  if (!await confirmAction('确认保存账户信息？')) return
  saving.value = true
  try {
    if (mode === 'create') {
      const username = values.username.trim()
      const result = await api.createAccount({ username, ...payload })
      dialogVisible.value = false
      ElMessage.success('账户已创建')
      showCredential('账户创建结果', username, result)
    } else {
      await api.updateAccount(target.id, payload)
      dialogVisible.value = false
      ElMessage.success('账户已更新')
      if (isSelf(target)) {
        try { await auth.refreshAccount() }
        catch { await leaveSession(); return }
      }
    }
    await reloadAfterWrite()
  } catch (e) {
    ElMessage.error(e.message || '操作失败')
  } finally {
    saving.value = false
  }
}

async function toggleEnabled(row) {
  if (!canToggle(row)) return
  const next = !row.enabled
  if (!await confirmAction(buildConfirmationMessage(`确认${next ? '启用' : '禁用'}账户「${row.username}」？`, [next ? '启用后允许该账户登录。' : '禁用后该账户不可登录。']))) return
  saving.value = true
  try {
    await api.updateAccount(row.id, { enabled: next })
    ElMessage.success(next ? '账户已启用' : '账户已禁用')
    if (!next && isSelf(row)) { await leaveSession(); return }
    await reloadAfterWrite()
  } catch (e) {
    ElMessage.error(e.message || '操作失败')
  } finally {
    saving.value = false
  }
}

async function handleDelete(row) {
  if (!canDelete(row)) return
  if (!await confirmAction(buildConfirmationMessage(`确认删除账户「${row.username}」？`, ['删除后该账户将无法登录。']), { confirmButtonText: '删除', confirmButtonClass: 'el-button--danger' })) return
  saving.value = true
  try {
    await api.deleteAccount(row.id)
    ElMessage.success('账户已删除')
    if (isSelf(row)) { await leaveSession(); return }
    await reloadAfterWrite()
  } catch (e) {
    ElMessage.error(e.message || '删除失败')
  } finally {
    saving.value = false
  }
}

async function handleResetPassword(row) {
  if (!canReset(row)) return
  if (!await confirmAction(buildConfirmationMessage(`确认重置账户「${row.username}」的密码？`, []))) return
  saving.value = true
  try {
    const result = await api.resetPassword(row.id)
    ElMessage.success('密码已重置')
    showCredential('密码重置结果', row.username, result)
    if (isSelf(row)) { auth.clearSession(); return }
    await reloadAfterWrite()
  } catch (e) {
    ElMessage.error(e.message || '重置失败')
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
          <el-form-item label="关键词" class="account-keyword">
            <el-input v-model="query.keyword" placeholder="搜索用户名或姓名" clearable class="account-search" @clear="search" />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" native-type="submit" :loading="loading"><UiIcon name="search" :size="16" />{{ t('common.search') }}</el-button>
            <el-button @click="resetQuery">{{ t('common.reset') }}</el-button>
          </el-form-item>
          <el-form-item v-if="canManage" class="account-create-action">
            <el-button type="primary" :disabled="saving" @click="openCreate">新建账户</el-button>
          </el-form-item>
        </el-form>
      </QueryPanel>
      <el-table ref="tableRef" :max-height="tableMaxHeight" :data="rows" row-key="id" class="records-table" v-loading="loading" border scrollbar-always-on :scrollbar-tabindex="0" :empty-text="error ? '查询失败，请重试' : '暂无匹配账户'">
        <el-table-column prop="id" label="账户 ID" min-width="90" />
        <el-table-column prop="username" label="用户名" min-width="130" show-overflow-tooltip />
        <el-table-column prop="displayName" label="姓名" min-width="120" show-overflow-tooltip>
          <template #default="{ row }">{{ row.displayName || '—' }}</template>
        </el-table-column>
        <el-table-column label="角色" width="110">
          <template #default="{ row }">{{ ROLE_LABEL[row.role] || row.role || '未知' }}</template>
        </el-table-column>
        <el-table-column label="启用状态" width="100">
          <template #default="{ row }"><el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '启用' : '禁用' }}</el-tag></template>
        </el-table-column>
        <el-table-column label="创建时间" min-width="165">
          <template #default="{ row }">{{ row.createAt || row.createdAt || '—' }}</template>
        </el-table-column>
        <el-table-column label="更新时间" min-width="165">
          <template #default="{ row }">{{ row.updateAt || row.updatedAt || '—' }}</template>
        </el-table-column>
        <el-table-column label="最近登录时间" min-width="165">
          <template #default="{ row }">{{ row.lastLoginAt || '—' }}</template>
        </el-table-column>
        <el-table-column label="操作" :width="canManage ? 190 : 130" fixed="right">
          <template #default="{ row }">
            <div class="account-row-actions">
              <el-button v-if="canManage" link type="primary" :disabled="saving || loading" @click="openEdit(row)">编辑</el-button>
              <el-tooltip v-if="canManage" :content="toggleReason(row)" :disabled="canToggle(row)" :trigger="['hover', 'focus', 'click']">
                <span class="status-action" :tabindex="canToggle(row) ? undefined : 0" :aria-label="canToggle(row) ? undefined : toggleReason(row)">
                  <el-button link type="primary" :class="{ 'account-status-locked': !canToggle(row) }" :disabled="saving || loading || !canToggle(row)" @click="toggleEnabled(row)">{{ row.enabled ? '禁用' : '启用' }}</el-button>
                </span>
              </el-tooltip>
              <el-dropdown v-if="canReset(row) || canDelete(row)" trigger="click" :disabled="saving || loading" @command="command => command === 'reset' ? handleResetPassword(row) : handleDelete(row)">
                <el-button link type="primary" :disabled="saving || loading" :aria-label="`更多：${row.username}`">更多</el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item v-if="canReset(row)" command="reset">重置密码</el-dropdown-item>
                    <el-dropdown-item v-if="canDelete(row)" command="delete" class="account-delete-action" divided>删除</el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
              <span v-if="!canManage && !canReset(row)" class="read-only">仅可查看</span>
            </div>
          </template>
        </el-table-column>
      </el-table>
      <RecordsFooter :current-page="appliedQuery?.page || 1" :page-size="appliedQuery?.pageSize || query.pageSize" :total="total" @update:current-page="changePage" @update:page-size="changePageSize" />
    </el-card>

    <el-dialog v-model="dialogVisible" :title="dialogMode === 'create' ? '新建账户' : '编辑账户'" width="460px" :close-on-click-modal="!saving" :show-close="!saving" :close-on-press-escape="!saving" @closed="form = emptyForm()">
      <el-form ref="accountFormRef" :model="form" :rules="formRules" label-width="90px" :disabled="saving">
        <el-form-item label="用户名" prop="username"><el-input v-model="form.username" :disabled="dialogMode === 'edit'" /></el-form-item>
        <el-form-item label="姓名" prop="displayName"><el-input v-model="form.displayName" /></el-form-item>
        <el-form-item label="角色" prop="role">
          <el-select v-model="form.role" :disabled="!canEditRole" style="width: 100%"><el-option v-for="o in roleOptions" :key="o.value" :label="o.label" :value="o.value" /></el-select>
          <span v-if="dialogMode === 'edit' && !canEditRole" class="role-hint">本人及管理员账户的角色不可修改。</span>
        </el-form-item>
        <el-form-item label="电话" prop="phone"><el-input v-model="form.phone" type="tel" placeholder="选填" /></el-form-item>
        <el-form-item label="邮箱" prop="email"><el-input v-model="form.email" placeholder="选填" /></el-form-item>
        <el-form-item label="备注" prop="remark"><el-input v-model="form.remark" type="textarea" :rows="3" placeholder="选填" /></el-form-item>
      </el-form>
      <template #footer><el-button :disabled="saving" @click="dialogVisible = false">取消</el-button><el-button type="primary" :loading="saving" @click="handleSubmit">确定</el-button></template>
    </el-dialog>

    <el-dialog v-model="credentialVisible" :title="credential.title" width="480px" :close-on-click-modal="false" @close="closeCredential">
      <p>账户：{{ credential.username }}</p>
      <template v-if="credential.password">
        <p>请妥善保管并交付密码，关闭后将不再显示。</p>
        <el-input :model-value="credential.password" type="password" show-password readonly autocomplete="off" aria-label="账户密码" />
      </template>
      <el-alert v-else title="操作成功，服务未返回密码。请联系系统管理员获取账户密码。" type="warning" :closable="false" />
      <template #footer><el-button type="primary" @click="credentialVisible = false">关闭</el-button></template>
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
