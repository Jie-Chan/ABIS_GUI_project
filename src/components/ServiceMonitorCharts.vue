<script setup>
import { computed } from 'vue'
import HostMetricChart from '@/components/HostMetricChart.vue'
import { monitorText } from '@/locales/monitor'

const props = defineProps({
  instances: { type: Array, required: true },
  trend: { type: Object, default: null },
  range: { type: Object, required: true },
  loading: Boolean,
})
const colors = ['#275bd7', '#087e75', '#bf5b0a', '#bb3674', '#6950b4', '#277493', '#925639', '#4f7d23']
const emptyText = computed(() => monitorText(props.loading ? 'messages.loadingTrend' : 'messages.noWindowData'))
// 等待新范围时保留原来的轴和图例尺寸，绘图区暂时显示加载提示。
const chartData = computed(previous => props.loading && previous ? previous : {
  range: props.range,
  trend: props.trend,
  windowEnd: Date.parse(props.trend?.windowEnd) || Date.now(),
})
const sources = computed(() => {
  const histories = new Map((chartData.value.trend?.history ?? []).map(entry => [entry.hostId, entry.points]))
  return props.instances.map((instance, index) => ({
    series: { key: `instance-${index}`, label: instance.name, color: colors[index % colors.length] },
    points: histories.get(instance.hostId) ?? [],
  }))
})
const series = computed(() => sources.value.map(source => source.series))
const charts = computed(() => {
  const gibibytes = sources.value.some(source => source.points.some(point => point.memoryUsedMiB >= 1024))
  const cpu = new Map(), memory = new Map(), network = new Map()
  function sampleAt(chart, collectedAt) {
    if (!chart.has(collectedAt)) chart.set(collectedAt, { collectedAt })
    return chart.get(collectedAt)
  }
  for (const { series: { key }, points } of sources.value) {
    for (const point of points) {
      const { collectedAt, cpuPercent, memoryUsedMiB, netRxBps, netTxBps } = point
      sampleAt(cpu, collectedAt)[key] = cpuPercent
      sampleAt(memory, collectedAt)[key] = gibibytes && Number.isFinite(memoryUsedMiB) ? memoryUsedMiB / 1024 : memoryUsedMiB
      const units = sampleAt(network, collectedAt)
      units[key] = Number.isFinite(netRxBps) && Number.isFinite(netTxBps) ? netRxBps + netTxBps : null
      units[`${key}-rx`] = netRxBps
      units[`${key}-tx`] = netTxBps
    }
  }
  const ordered = chart => [...chart.values()].sort((a, b) => a.collectedAt.localeCompare(b.collectedAt))
  return [
    { title: monitorText('metrics.containerCpu'), unit: '%', adaptiveCpuAxis: true, history: ordered(cpu) },
    { title: monitorText('metrics.containerMemory'), unit: gibibytes ? 'GiB' : 'MiB', history: ordered(memory) },
    { title: monitorText('metrics.containerNetwork'), unit: 'B/s', history: ordered(network), tooltipFields: series.value.flatMap(({ key, label, color }) => [
      { key: `${key}-rx`, seriesKey: key, label: monitorText('metrics.instanceReceive', { name: label }), color },
      { key: `${key}-tx`, seriesKey: key, label: monitorText('metrics.instanceTransmit', { name: label }), color },
    ]) },
  ]
})
</script>

<template>
  <div class="service-trends" role="group" :aria-label="monitorText('accessibility.serviceCharts', { range: range.label })" :aria-busy="loading">
    <HostMetricChart v-for="chart in charts" :key="chartData.range.durationMs + ':' + chart.title" v-bind="chart" :series="series"
      :window-end="chartData.windowEnd" :range="chartData.range" independent-series :show-current="false"
      :fill-opacity="0.22" :loading="loading" :empty-text="emptyText" />
  </div>
</template>

<style scoped>
.service-trends { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (min-width: 840px) {
  @container monitor (min-width: 761px) {
    .service-trends { flex: 1 0 auto; grid-template-rows: auto auto minmax(min-content, 1fr); row-gap: 0; }
    .service-trends :deep(.metric-card) { grid-row: 1 / 4; grid-template-rows: subgrid; align-content: stretch; }
    .service-trends :deep(.metric-heading) { grid-row: 1; }
    .service-trends :deep(.metric-controls) { grid-row: 2; }
    .service-trends :deep(.metric-plot) { grid-row: 3; display: flex; flex-direction: column; min-height: 0; }
    .service-trends :deep(.metric-trend) { display: flex; flex-direction: column; flex: 1; }
    .service-trends :deep(.metric-frame) { flex: 1 0 auto; }
    .service-trends :deep(.metric-tooltip.is-touch) { position: absolute; inset-inline-start: 8px; margin: 0; }
  }
}
@container monitor (max-width: 760px) {
  .service-trends { grid-template-columns: minmax(0, 1fr); }
}
</style>
