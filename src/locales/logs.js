import { t } from './index.js'
import { normalizeLogApi, normalizeLogFeature } from '../constants/log.js'

export function logText(key, variables, fallback) {
  return t(`logs.${key}`, variables, fallback)
}

export function logLabel(group, value, fallback = value || '—') {
  return value ? logText(`${group}.${value}`, {}, fallback) : fallback
}

export function modalityLabel(modality) {
  return logLabel('modalities', normalizeLogFeature(modality))
}

export function apiTypeLabel(api) {
  return logLabel('apiTypes', normalizeLogApi(api))
}
