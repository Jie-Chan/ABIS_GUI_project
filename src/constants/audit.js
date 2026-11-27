import zh from '../locales/zh-CN/audits.json' with { type: 'json' }
import accountsZh from '../locales/zh-CN/accounts.json' with { type: 'json' }

/** 审计接口的动作和结果取值。 */
export const AUDIT_ACTION = {
  LOGIN: 'login',
  LOGOUT: 'logout',
  CHANGE_PASSWORD: 'change password',
  UPDATE_THRESHOLD: 'update matching threshold',
  CREATE_ACCOUNT: 'create user',
  UPDATE_ACCOUNT: 'update user',
  ENABLE_ACCOUNT: 'Enable user',
  DISABLE_ACCOUNT: 'Disable user',
  RESET_PASSWORD: 'reset password',
  DELETE_ACCOUNT: 'delete user',
}
export const AUDIT_ACTIONS = Object.values(AUDIT_ACTION)
export const AUDIT_RESULT = { SUCCESS: 'success', FAILURE: 'fail' }
export const AUDIT_RESULTS = Object.values(AUDIT_RESULT)

// Mock 的旧查询条件和展示数据使用中文标签。
function codesByLabel(labels) {
  return new Map(Object.entries(labels).map(([code, label]) => [label, code]))
}
const actionCodes = codesByLabel(zh.actions)
actionCodes.set('登录成功', AUDIT_ACTION.LOGIN)
actionCodes.set('登录失败', AUDIT_ACTION.LOGIN)
actionCodes.set('登出', AUDIT_ACTION.LOGOUT)
actionCodes.set('本人改密', AUDIT_ACTION.CHANGE_PASSWORD)
actionCodes.set('创建账户', AUDIT_ACTION.CREATE_ACCOUNT)
actionCodes.set('密码重置', AUDIT_ACTION.RESET_PASSWORD)
const resultCodes = codesByLabel(zh.results)
const failureCodes = codesByLabel(zh.failureCategories)
const roleCodes = codesByLabel(zh.roles)
const thresholdTargetCodes = codesByLabel(zh.thresholdTargets)
thresholdTargetCodes.set('人脸 1:N 去重阈值', 'face')
thresholdTargetCodes.set('指纹 1:N 去重阈值', 'finger')
const accountStatusCodes = codesByLabel({
  enabled: accountsZh.status.enabled,
  disabled: accountsZh.status.disabled,
})

export const normalizeAuditAction = value => actionCodes.get(value) ?? value
export const normalizeAuditResult = value => resultCodes.get(value) ?? value
export const normalizeAuditFailure = value => failureCodes.get(value) ?? value
export const normalizeAuditRole = value => roleCodes.get(value) ?? value
export const normalizeAuditThresholdTarget = value => thresholdTargetCodes.get(value) ?? value
export const normalizeAuditAccountStatus = value => accountStatusCodes.get(value) ?? value

export function parseAuditThresholdChange(value) {
  if (typeof value !== 'string') return null
  return /^人脸\s+(?<face>\d+)，\s*指纹\s+(?<finger>\d+)$/.exec(value)?.groups ?? null
}
