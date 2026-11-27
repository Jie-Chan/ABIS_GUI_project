import { locale } from '../locales/index.js'

const numberFormats = new Map()

function formatDecimal(value, minimumFractionDigits = 0, maximumFractionDigits = 2) {
  const language = locale.value
  const key = `${language}:${minimumFractionDigits}:${maximumFractionDigits}`
  if (!numberFormats.has(key)) {
    numberFormats.set(key, new Intl.NumberFormat(language, { minimumFractionDigits, maximumFractionDigits, useGrouping: false }))
  }
  return numberFormats.get(key).format(value)
}

function withUnit(text, unit) {
  if (!unit) return text
  const space = locale.value === 'fr-FR' ? '\u00a0' : unit === '%' ? '' : ' '
  return `${text}${space}${unit}`
}

export function rateUnit(value) {
  if (value >= 1024 ** 2) return { label: 'MiB/s', divisor: 1024 ** 2 }
  if (value >= 1024) return { label: 'KiB/s', divisor: 1024 }
  return { label: 'B/s', divisor: 1 }
}

export function formatMetric(value, unit = '') {
  if (!Number.isFinite(value)) return '—'
  const text = value > 0 && value < 0.01 ? `<${formatDecimal(0.01)}` : formatDecimal(value)
  return withUnit(text, unit)
}

export function formatRate(value) {
  if (!Number.isFinite(value)) return '—'
  const { label, divisor } = rateUnit(value)
  return divisor === 1 ? formatMetric(value, label) : withUnit(formatDecimal(value / divisor, 2, 2), label)
}

export function formatCpuTick(value, { ticks, fractionDigits }) {
  if (fractionDigits > 6) {
    const [mantissa, exponent] = value.toExponential(1).split('e')
    return withUnit(`${formatDecimal(Number(mantissa), 1, 1)}e${exponent}`, '%')
  }
  return withUnit(formatDecimal(value, ticks.at(-1) < 1 ? fractionDigits : 0, fractionDigits), '%')
}

export function containerCpuAxis(peak) {
  if (peak === 0) return { ticks: [0, 0.05, 0.10, 0.15], fractionDigits: 2 }
  const target = peak * 1.2
  const minimumStep = target / (peak < 1 ? 4 : 5)
  const exponent = Math.floor(Math.log10(minimumStep))
  const magnitude = 10 ** exponent
  const factor = [1, 2, 2.5, 5, 10].find(value => value * magnitude >= minimumStep) ?? 10
  const step = factor * magnitude
  const intervals = Math.max(3, Math.ceil(target / step - 1e-10))
  const ticks = Array.from({ length: intervals + 1 }, (_, index) => Number((index * step).toPrecision(12)))
  return { ticks, fractionDigits: Math.max(0, (factor === 2.5 ? 1 : 0) - exponent) }
}
