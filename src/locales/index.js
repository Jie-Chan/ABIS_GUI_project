import { readonly, ref } from 'vue'
import common from './zh-CN/common.json' with { type: 'json' }
import accounts from './zh-CN/accounts.json' with { type: 'json' }
import applicants from './zh-CN/applicants.json' with { type: 'json' }
import logs from './zh-CN/logs.json' with { type: 'json' }
import monitor from './zh-CN/monitor.json' with { type: 'json' }
import audits from './zh-CN/audits.json' with { type: 'json' }
import errors from './zh-CN/errors.json' with { type: 'json' }
import commonEn from './en-US/common.json' with { type: 'json' }
import accountsEn from './en-US/accounts.json' with { type: 'json' }
import applicantsEn from './en-US/applicants.json' with { type: 'json' }
import logsEn from './en-US/logs.json' with { type: 'json' }
import monitorEn from './en-US/monitor.json' with { type: 'json' }
import auditsEn from './en-US/audits.json' with { type: 'json' }
import errorsEn from './en-US/errors.json' with { type: 'json' }
import commonFr from './fr-FR/common.json' with { type: 'json' }
import accountsFr from './fr-FR/accounts.json' with { type: 'json' }
import applicantsFr from './fr-FR/applicants.json' with { type: 'json' }
import logsFr from './fr-FR/logs.json' with { type: 'json' }
import monitorFr from './fr-FR/monitor.json' with { type: 'json' }
import auditsFr from './fr-FR/audits.json' with { type: 'json' }
import errorsFr from './fr-FR/errors.json' with { type: 'json' }

const defaultLocale = 'zh-CN'
const preferenceKey = 'abis_console_locale'
const messages = {
  'zh-CN': { common, accounts, applicants, logs, monitor, audits, errors },
  'en-US': { common: commonEn, accounts: accountsEn, applicants: applicantsEn, logs: logsEn, monitor: monitorEn, audits: auditsEn, errors: errorsEn },
  'fr-FR': { common: commonFr, accounts: accountsFr, applicants: applicantsFr, logs: logsFr, monitor: monitorFr, audits: auditsFr, errors: errorsFr },
}

const language = ref(defaultLocale)
export const locale = readonly(language)

function updateDocumentLanguage() {
  if (globalThis.document) document.documentElement.lang = language.value
}
updateDocumentLanguage()

function supportsLocale(code) {
  return typeof code === 'string' && Object.hasOwn(messages, code)
}

export function initializeLocale(configuredLocale) {
  let preference
  try { preference = globalThis.localStorage?.getItem(preferenceKey) } catch { /* 使用配置的语言 */ }
  setLocale([preference, configuredLocale].find(supportsLocale) ?? defaultLocale)
}

export function setLocale(code, { remember = false } = {}) {
  if (!supportsLocale(code)) return
  language.value = code
  updateDocumentLanguage()
  if (remember) {
    try { globalThis.localStorage?.setItem(preferenceKey, code) } catch { /* 当前页面仍可切换语言 */ }
  }
}

export function t(key, variables = {}, fallback = key) {
  const parts = key.split('.')
  const lookup = dictionary => parts.reduce((group, part) => group?.[part], dictionary)
  const template = lookup(messages[language.value]) ?? lookup(messages[defaultLocale])
  if (typeof template !== 'string') return fallback
  return template.replace(/\{(\w+)\}/g, (placeholder, name) => String(variables[name] ?? placeholder))
}
