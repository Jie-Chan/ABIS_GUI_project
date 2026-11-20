import { monitorText } from '../locales/monitor.js'

export const MONITOR_STATUS_META = {
  normal: { label: monitorText('status.normal'), tagType: 'success' },
  running: { label: monitorText('status.running'), tagType: 'primary' },
  abnormal: { label: monitorText('status.abnormal'), tagType: 'danger' },
  unknown: { label: monitorText('status.unknown'), tagType: 'info' },
}
export const MONITOR_REFRESH_INTERVAL_MS = 60 * 1000
export const MONITOR_HEALTH_PATH = '/abis-admin/monitor/health'

export const MONITOR_SERVICE_GROUPS = [
  { id: 'application', serviceIds: ['abis-system', 'gateway'] },
  { id: 'algorithm', serviceIds: ['face', 'fingerprint'] },
  { id: 'storage', serviceIds: ['postgresql', 'minio'] },
]
export const MONITOR_SERVICE_IDS = new Set(MONITOR_SERVICE_GROUPS.flatMap(group => group.serviceIds))
