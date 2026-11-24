import { t } from './index.js'

export function logText(key, variables, fallback) {
  return t(`logs.${key}`, variables, fallback)
}

export function logLabel(group, value, fallback = value || '—') {
  return value ? logText(`${group}.${value}`, {}, fallback) : fallback
}
