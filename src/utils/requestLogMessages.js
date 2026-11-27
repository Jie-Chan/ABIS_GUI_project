import { shallowRef } from 'vue'
import { readDisplayConfig } from './displayConfig'

const messageConfig = shallowRef(null)
let loading

export function loadRequestLogMessages() {
  loading ??= readDisplayConfig('request-log-messages.json').then(config => {
    messageConfig.value = config
  })
  return loading
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function messageKey(message) {
  return text(message).toLowerCase().replace(/[.!?](?=\s|$)/g, '').replace(/\s+/g, ' ')
}

function findMessage(entries, message, code) {
  if (!Array.isArray(entries)) return undefined
  const key = messageKey(message)
  const matches = entries.filter(entry => entry && (
    messageKey(entry.message) === key
    || (Array.isArray(entry.aliases) && entry.aliases.some(alias => messageKey(alias) === key))
  ))
  return matches.find(entry => String(entry.code) === code) ?? matches[0]
}

export function requestLogFailureDescription(responseBody, locale) {
  const message = text(responseBody?.message)
  const error = text(responseBody?.error)
  const code = String(responseBody?.code ?? '').trim()
  const config = messageConfig.value
  const business = message && findMessage(config?.business, message, code)
  if (message && String(business?.code ?? code) !== '200') {
    return { text: text(business?.labels?.[locale]) || message, source: 'business' }
  }
  if (error) {
    const system = findMessage(config?.system, error)
    return { text: text(system?.labels?.[locale]) || error, source: 'system' }
  }
  return null
}
