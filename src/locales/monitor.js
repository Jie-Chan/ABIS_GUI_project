import messages from './zh-CN/monitor.json' with { type: 'json' }
import { formatDateTime } from '../utils/datetime.js'

export function monitorText(key, variables = {}) {
  const template = key.split('.').reduce((value, part) => value?.[part], messages)
  if (typeof template !== 'string') return key
  return template.replace(/\{(\w+)\}/g, (placeholder, name) => String(variables[name] ?? placeholder))
}

export function monitorLocale() {
  return globalThis.document?.documentElement.lang || 'zh-CN'
}

export function formatMonitorDateTime(value) {
  const date = new Date(value)
  const locale = monitorLocale()
  if (/^zh(?:-|$)/i.test(locale)) return formatDateTime(date)
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(date)
}
