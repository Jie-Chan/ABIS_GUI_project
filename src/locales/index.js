import { readonly, ref } from 'vue'
import common from './zh-CN/common.json' with { type: 'json' }
import applicants from './zh-CN/applicants.json' with { type: 'json' }
import logs from './zh-CN/logs.json' with { type: 'json' }
import monitor from './zh-CN/monitor.json' with { type: 'json' }
import audits from './zh-CN/audits.json' with { type: 'json' }
import errors from './zh-CN/errors.json' with { type: 'json' }
import commonEn from './en-US/common.json' with { type: 'json' }
import applicantsEn from './en-US/applicants.json' with { type: 'json' }
import logsEn from './en-US/logs.json' with { type: 'json' }
import auditsEn from './en-US/audits.json' with { type: 'json' }
import errorsEn from './en-US/errors.json' with { type: 'json' }

const defaultLocale = 'zh-CN'
const messages = {
  'zh-CN': { common, applicants, logs, monitor, audits, errors },
  'en-US': { common: commonEn, applicants: applicantsEn, logs: logsEn, audits: auditsEn, errors: errorsEn },
}

const language = ref(defaultLocale)
export const locale = readonly(language)

function updateDocumentLanguage() {
  if (globalThis.document) document.documentElement.lang = language.value
}
updateDocumentLanguage()

export function setLocale(code) {
  if (!Object.hasOwn(messages, code)) return
  language.value = code
  updateDocumentLanguage()
}

export function t(key, variables = {}, fallback = key) {
  const parts = key.split('.')
  const lookup = dictionary => parts.reduce((group, part) => group?.[part], dictionary)
  const template = lookup(messages[language.value]) ?? lookup(messages[defaultLocale])
  if (typeof template !== 'string') return fallback
  return template.replace(/\{(\w+)\}/g, (placeholder, name) => String(variables[name] ?? placeholder))
}
