import { t } from '../locales/index.js'

const statusKeys = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'VALIDATION_ERROR',
  429: 'TOO_MANY_REQUESTS',
}

const requestOperations = [
  [/^\/auth\/login$/, 'login'],
  [/^\/auth\/change-password$/, 'changePassword'],
  [/^\/accounts\/[^/]+(?:\/reset-password)?$/, 'account'],
  [/^\/applicants\/[^/]+$/, 'applicant'],
  [/^\/images\/current$/, 'image'],
  [/^\/logs\/export$/, 'logExport'],
  [/^\/audits\/export$/, 'auditExport'],
  [/^\/logs\/[^/]+\/comparison-images$/, 'comparison'],
  [/^\/logs\/[^/]+$/, 'log'],
  [/^\/monitor\/health$/, 'monitorHealth'],
  [/^\/monitor\/hosts$/, 'hostResources'],
]

export class LocalizedError extends Error {
  constructor(messageKey, variables = {}, details = {}) {
    super()
    this.messageKey = messageKey
    this.variables = variables
    Object.assign(this, details)
  }

  get message() {
    return t(this.messageKey, this.variables)
  }
}

export function managementError(body, { url = '', status, fallback = 'errors.operationFailed' } = {}) {
  const path = url.split(/[?#]/, 1)[0].replace(/^\/abis-admin(?=\/)/, '')
  const operation = requestOperations.find(([pattern]) => pattern.test(path))?.[1]
  const responseStatus = status >= 400 ? status : body?.code
  const statusKey = statusKeys[responseStatus] ?? (responseStatus >= 500 && responseStatus <= 599 ? 'INTERNAL_ERROR' : undefined)
  const candidates = [body?.errorKey, statusKey].filter(key => typeof key === 'string' && key)
  const messageKeys = candidates.flatMap(key => [
    ...(operation ? [`errors.operations.${operation}.${key}`] : []),
    `errors.keys.${key}`,
  ])
  const messageKey = messageKeys.find(key => t(key, {}, '')) ?? fallback
  return new LocalizedError(messageKey, { status }, {
    code: body?.errorKey || body?.code,
    status,
    serverMessage: body?.msg || body?.message,
  })
}
