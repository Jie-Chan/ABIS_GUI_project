export const DEFAULT_DATE_TIME_FORMAT = 'YYYY-MM-DD HH:mm:ss'

const DATE_TIME_TOKENS = /YYYY|MM|DD|HH|mm|ss/g
const DATE_TIME_FIELDS = { YYYY: 'year', MM: 'month', DD: 'day', HH: 'hour', mm: 'minute', ss: 'second' }
const SOURCE_DATE_TIME = /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})[T ](?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2})(?:\.\d+)?(?<offset>Z|[+-]\d{2}:?\d{2})?$/

/** 把 Date 格式化为 'YYYY-MM-DD HH:mm:ss' */
export function formatDateTime(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
         `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function createDisplayDateTimeFormatter(timeZone, { preserveSourceTime = false } = {}) {
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  })
  return (value, format = DEFAULT_DATE_TIME_FORMAT) => {
    if (typeof value !== 'string' || !value.trim()) return '—'
    const timestamp = value.trim()
    const isoTime = Date.parse(timestamp.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T'))
    const parsed = Number.isFinite(isoTime) ? isoTime : Date.parse(timestamp)
    if (!Number.isFinite(parsed)) return '—'

    const source = SOURCE_DATE_TIME.exec(timestamp)?.groups
    const parts = source && (preserveSourceTime || !source.offset)
      ? source
      : Object.fromEntries(clock.formatToParts(parsed).map(({ type, value }) => [type, value]))
    const pattern = typeof format === 'string' && format.match(DATE_TIME_TOKENS) ? format : DEFAULT_DATE_TIME_FORMAT
    return pattern.replace(DATE_TIME_TOKENS, token => parts[DATE_TIME_FIELDS[token]].padStart(token.length, '0'))
  }
}

export const formatDisplayDateTime = createDisplayDateTimeFormatter()
