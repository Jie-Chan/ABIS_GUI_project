import { monitorText } from '../locales/monitor.js'

export const MONITOR_STATUS_META = {
  normal: { get label() { return monitorText('status.normal') }, tagType: 'success' },
  abnormal: { get label() { return monitorText('status.abnormal') }, tagType: 'danger' },
  unknown: { get label() { return monitorText('status.unknown') }, tagType: 'info' },
}
export const MONITOR_INSTANCE_STATUSES = new Set([...Object.keys(MONITOR_STATUS_META), 'running'])
export const MONITOR_REFRESH_INTERVAL_MS = 60 * 1000
export const MONITOR_HEALTH_PATH = '/abis-admin/monitor/health'

export const MONITOR_SERVICE_GROUPS = [
  { id: 'application', serviceIds: ['abis-system', 'gateway'] },
  { id: 'algorithm', serviceIds: ['face', 'fingerprint'] },
  { id: 'storage', serviceIds: ['postgresql', 'minio'] },
]
export const MONITOR_SERVICE_IDS = new Set(MONITOR_SERVICE_GROUPS.flatMap(group => group.serviceIds))
