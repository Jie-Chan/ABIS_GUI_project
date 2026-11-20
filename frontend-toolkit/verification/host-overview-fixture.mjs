import { DEFAULT_HOST_RESOURCE_RANGE, HOST_RESOURCES_PATH } from '../../src/constants/hostResources.js'
import { MONITOR_HEALTH_PATH } from '../../src/constants/monitor.js'

export const testHosts = [
  ['app-1', '应用服务器 01', 'Application Server 01'],
  ['app-2', '应用服务器 02'],
  ['algorithm-vm-1', '算法服务 VM1', 'Algorithm Service VM1'],
  ['algorithm-vm-2', '算法服务 VM2'],
  ['database-vm-1', 'PostgreSQL VM1'],
  ['database-vm-2', 'PostgreSQL VM2'],
  ['database-vm-3', 'PostgreSQL VM3'],
  ['minio-vm', 'MinIO VM'],
].map(([hostId, name, english], index) => ({
  hostId, displayName: { 'zh-CN': name, ...(english ? { 'en-US': english } : {}) },
  ip: `10.200.51.${index + 121}`, mapped: index === 0,
}))

export const sampleHost = ({ hostId, displayName, ip }) => ({ id: hostId, name: displayName['zh-CN'], ip })

export function serviceInstance(hostId, status, hosts = testHosts) {
  const { displayName, ip } = hosts.find(host => host.hostId === hostId)
  return { hostId, displayName, ...(ip ? { ip } : {}), status }
}

export async function stubHealth(page, base) {
  const endpoint = `${base}${MONITOR_HEALTH_PATH}`
  await page.route(url => url.origin === base && url.pathname === MONITOR_HEALTH_PATH, route => {
    const at = new Date().toISOString()
    const params = new URL(route.request().url()).searchParams
    const serviceId = params.get('serviceId')
    const range = params.get('range') ?? DEFAULT_HOST_RESOURCE_RANGE
    const items = [
      { serviceId: 'abis-system', instances: [serviceInstance('app-1', 'normal')] },
      { serviceId: 'gateway', instances: [serviceInstance('app-1', 'running')] },
      { serviceId: 'face', instances: [serviceInstance('app-1', 'abnormal')] },
    ]
    const trend = serviceId ? { serviceId, range, windowEnd: at, history: [] } : undefined
    return route.fulfill({ json: { fetchedAt: at, items, trend } })
  })
  return endpoint
}

export async function stubHostOverview(page, base, hosts = testHosts) {
  const endpoint = `${base}${HOST_RESOURCES_PATH}`
  await page.route(endpoint, route => route.fulfill({
    json: { hosts, items: hosts.filter(host => host.mapped).map(host => ({ ...sampleHost(host), sample: null, history: [] })) },
  }))
  return endpoint
}
