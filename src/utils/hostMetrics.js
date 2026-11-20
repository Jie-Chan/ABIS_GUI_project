const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2, useGrouping: false })
const rateDecimal = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false,
})

export function rateUnit(value) {
  if (value >= 1024 ** 2) return { label: 'MiB/s', divisor: 1024 ** 2 }
  if (value >= 1024) return { label: 'KiB/s', divisor: 1024 }
  return { label: 'B/s', divisor: 1 }
}

export function formatMetric(value, unit = '') {
  if (!Number.isFinite(value)) return '—'
  const text = value > 0 && value < 0.01 ? '<0.01' : number.format(value)
  return unit && unit !== '%' ? `${text} ${unit}` : `${text}${unit}`
}

export function formatRate(value) {
  if (!Number.isFinite(value)) return '—'
  const { label, divisor } = rateUnit(value)
  return divisor === 1 ? formatMetric(value, label) : `${rateDecimal.format(value / divisor)} ${label}`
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
