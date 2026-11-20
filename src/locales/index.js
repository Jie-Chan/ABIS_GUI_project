import common from './zh-CN/common.json' with { type: 'json' }
import applicants from './zh-CN/applicants.json' with { type: 'json' }
import monitor from './zh-CN/monitor.json' with { type: 'json' }

const messages = { common, applicants, monitor }

export function t(key, variables = {}, fallback = key) {
  const template = key.split('.').reduce((group, part) => group?.[part], messages)
  if (typeof template !== 'string') return fallback
  return template.replace(/\{(\w+)\}/g, (placeholder, name) => String(variables[name] ?? placeholder))
}
