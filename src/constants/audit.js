import zh from '../locales/zh-CN/audits.json' with { type: 'json' }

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
const resultCodes = codesByLabel(zh.results)
const failureCodes = codesByLabel(zh.failureCategories)

export const normalizeAuditAction = value => actionCodes.get(value) ?? value
export const normalizeAuditResult = value => resultCodes.get(value) ?? value
export const normalizeAuditFailure = value => failureCodes.get(value) ?? value
