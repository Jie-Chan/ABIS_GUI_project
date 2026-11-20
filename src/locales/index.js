import common from './zh-CN/common.json'
import applicants from './zh-CN/applicants.json'

const messages = { common, applicants }

export function t(key) {
  const message = key.split('.').reduce((group, part) => group?.[part], messages)
  return typeof message === 'string' ? message : key
}
