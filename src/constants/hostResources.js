import { monitorText } from '../locales/monitor.js'

export const HOST_RESOURCES_PATH = '/abis-admin/monitor/hosts'
export const DEFAULT_HOST_RESOURCE_RANGE = '1h'
export const HOST_RESOURCE_GROUPS = {
  get application() { return monitorText('hostGroups.application') },
  get algorithm() { return monitorText('hostGroups.algorithm') },
  get storage() { return monitorText('hostGroups.storage') },
}

const minute = 60_000
const hour = 60 * minute
const day = 24 * hour
export const HOST_RESOURCE_RANGES = Object.freeze({
  '1h': { get label() { return monitorText('ranges.1h') }, type: '1m', durationMs: hour, intervalMs: minute },
  '12h': { get label() { return monitorText('ranges.12h') }, type: '10m', durationMs: 12 * hour, intervalMs: 10 * minute },
  '24h': { get label() { return monitorText('ranges.24h') }, type: '20m', durationMs: day, intervalMs: 20 * minute },
  '1w': { get label() { return monitorText('ranges.1w') }, type: '120m', durationMs: 7 * day, intervalMs: 2 * hour, dateAxis: true },
  '30d': { get label() { return monitorText('ranges.30d') }, type: '480m', durationMs: 30 * day, intervalMs: 8 * hour, dateAxis: true },
})
