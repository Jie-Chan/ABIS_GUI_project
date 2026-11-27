import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beszelHostResourcesPlugin, loadBeszelConfig } from '../../server/beszelHostResources.js'

const directory = await mkdtemp(join(tmpdir(), 'abis-beszel-'))
const file = join(directory, 'beszel.json')
const app = { hostId: 'app-1', systemId: 'system000000001', displayName: { 'zh-CN': '应用服务器 01', 'en-US': 'Application Server 01', 'fr-FR': 'Serveur d’applications 01' }, ip: '192.0.2.1',
  services: { 'abis-system': 'system', gateway: 'gateway', face: 'face', fingerprint: 'finger' } }
const vm = { hostId: 'vm-east', systemId: 'system000000002', displayName: { 'zh-CN': '测试节点 02' }, ip: '192.0.2.2', group: 'algorithm',
  services: { face: 'face-east' }, serviceDisplayNames: { face: { 'zh-CN': '人脸服务东区 ', 'en-US': 'Face Service East', 'fr-FR': ' Service facial Est ' } } }
const placeholder = { hostId: 'app-2', displayName: { 'zh-CN': '应用服务器 02' }, systemId: null }
const hub = { baseUrl: 'http://beszel.test', usernameEnv: 'BESZEL_USER', passwordEnv: 'BESZEL_PASSWORD', tokenEnv: 'BESZEL_TOKEN' }
const token = 'fixture-only'
const now = Date.now()
const at = elapsed => new Date(now - elapsed).toISOString()
const pass = name => console.log('PASS', name)
const calls = []
const expectedRanges = { '1h': ['1m', 60], '12h': ['10m', 720], '24h': ['20m', 1440], '1w': ['120m', 10080], '30d': ['480m', 43200] }
const windowByType = new Map(Object.values(expectedRanges))
let failedHistory = false
let failedStatus = false
let failedHostHistory = false
let failedHostConnection = false
let changedStatuses = false
let handler
const realFetch = globalThis.fetch

globalThis.fetch = async input => {
  const url = new URL(input)
  assert.equal(url.origin, hub.baseUrl)
  const [, , , collection, , id] = url.pathname.split('/')
  const filter = url.searchParams.get('filter')
  const system = id ?? filter?.match(/system = "([^"]+)"/)?.[1]
  assert.ok([app.systemId, vm.systemId].includes(system))
  calls.push({ collection, system, url })
  if (collection === 'systems') {
    assert.equal(url.searchParams.get('fields'), 'id,status')
    if (failedHostConnection && system === vm.systemId) return new Response('', { status: 404 })
    return Response.json({ id, status: system === app.systemId ? 'up' : 'down' })
  }
  const row = (name, status, health, updated = at(10_000)) => ({ name, status, health, updated })
  if (collection === 'containers') {
    if (failedStatus === 'all' || failedStatus === system) return new Response('', { status: 503 })
    if (system === vm.systemId) {
      return Response.json({ items: [row('face-east', 'Up 1 minute (unhealthy)', 3)] })
    }
    const items = changedStatuses
      ? [row('system', 'Up 2 hours', 2, at(125_000)), row('gateway', 'Exited (1)', 2),
        row('face', 'Up 5 seconds (health: starting)', 1), row('finger-print', 'Up 15 hours', 2)]
      : [row('system', 'Up 2 hours', 2), row('gateway', 'Up 2 hours (healthy)', 2),
        row('face', 'Up 2 hours (healthy)', 2), row('finger', 'Up 2 hours (healthy)', 2), row('minio', 'Up 2 hours', 2)]
    return Response.json({ items })
  }
  if (collection === 'container_stats') {
    assert.equal(url.searchParams.get('fields'), 'created,stats')
    assert.equal(url.searchParams.get('sort'), 'created')
    const [, type, start, end] = filter.match(/type = "([^"]+)" && created >= "([^"]+Z)" && created <= "([^"]+Z)"/)
    assert.equal(Date.parse(end) - Date.parse(start), windowByType.get(type) * 60_000)
    if (failedHistory && system === vm.systemId) return new Response('', { status: 503 })
    const items = system === app.systemId ? [
      { created: at(30_000), stats: [{ n: 'face-extra', c: 500, m: 2000 }, { n: 'face', c: 0, m: 1600, b: [10, 0] }, { n: 'gateway', c: 1, m: 17 }] },
      { created: at(90_000), stats: [{ n: 'face', c: 1.3, m: 1500, b: [0, 50] }, { n: 'gateway', c: 1, m: 17, ns: 1.5, nr: 0.5 }] },
      { created: at(150_000), stats: [{ n: 'face-extra', c: 50, m: 99 }, { n: 'gateway', c: 1, m: 17, b: [0, 12], ns: 1, nr: 1 }] },
      { created: at(3_700_000), stats: [{ n: 'face', c: 40, m: 15 }] },
      { created: at(-60_000), stats: [{ n: 'face', c: 120, m: 15 }] },
    ] : [{ created: at(55_000), stats: [{ n: 'face-east', c: 12, m: 780, b: [7, 9] }] }]
    return Response.json({ items })
  }
  assert.equal(collection, 'system_stats')
  if (failedHostHistory && system === app.systemId && filter.includes('type = "10m"')) return new Response('', { status: 503 })
  return Response.json({ items: [] })
}

async function configure(hosts) {
  await writeFile(file, JSON.stringify({ hub, hosts }))
  const plugin = beszelHostResourcesPlugin(loadBeszelConfig(file), { [hub.tokenEnv]: token })
  plugin.configureServer({ middlewares: { use: fn => { handler = fn } } })
}
async function request(url, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const response = {
      setHeader() {},
      end(body) { resolve({ status: this.statusCode, body: JSON.parse(body) }) },
    }
    handler({ url, method, headers }, response, () => reject(new Error('API route missed'))).catch(reject)
  })
}
const health = '/abis-admin/monitor/health'
const statuses = items => Object.fromEntries(items.map(item => [item.serviceId, item.instances.map(instance => instance.status)]))

try {
  await configure([app, { ...placeholder, services: {} }])
  const { body: single } = await request(health)
  assert.deepEqual(statuses(single.items), { 'abis-system': ['normal'], gateway: ['running'], face: ['normal'], fingerprint: ['normal'] })
  assert.ok(single.items.every(item => item.instances[0].hostId === app.hostId))
  assert.equal(single.trend, undefined)
  assert.deepEqual(calls.map(call => call.collection), ['systems', 'containers'])
  const { body: roster } = await request('/abis-admin/monitor/hosts')
  assert.deepEqual(roster.hosts, [
    { hostId: app.hostId, displayName: app.displayName, ip: app.ip, mapped: true },
    { hostId: placeholder.hostId, displayName: placeholder.displayName, mapped: false },
  ])
  assert.deepEqual(roster.items.map(item => item.id), [app.hostId])
  assert.ok(!JSON.stringify({ single, roster }).includes(app.systemId))
  pass('single-host configuration reports four services, and the roster includes unconnected hosts without querying them')

  await configure([{ ...app, services: { ...app.services, minio: 'minio' } }, placeholder])
  const { body: added } = await request(health)
  assert.deepEqual(statuses(added.items).minio, ['normal'])
  assert.equal(added.items.length, 5)
  pass('adding an instance to the deployment config includes the existing MinIO container in the service summary')

  await configure([vm, { ...app, displayName: { 'zh-CN': '重命名的应用服务器', 'en-US': 'Renamed Server' }, services: { ...app.services, postgresql: null } }, { ...placeholder, services: { minio: 'minio-offline', face: null } }])
  calls.length = 0
  const { body: face } = await request(health + '?serviceId=face')
  assert.equal(face.trend.serviceId, 'face')
  assert.equal(face.trend.range, '1h')
  const faceInstances = face.items.find(item => item.serviceId === 'face').instances
  assert.deepEqual(faceInstances.map(i => [i.hostId, i.status, i.displayName['zh-CN']]), [
    [vm.hostId, 'abnormal', '测试节点 02'], [app.hostId, 'normal', '重命名的应用服务器'],
  ])
  assert.deepEqual(faceInstances.map(i => i.instanceDisplayName), [
    { 'zh-CN': '人脸服务东区', 'en-US': 'Face Service East', 'fr-FR': 'Service facial Est' }, undefined,
  ])
  assert.deepEqual(face.trend.history, [
    { hostId: vm.hostId, points: [{ collectedAt: at(55_000), cpuPercent: 12, memoryUsedMiB: 780, netRxBps: 9, netTxBps: 7 }] },
    { hostId: app.hostId, points: [
      { collectedAt: at(90_000), cpuPercent: 1.3, memoryUsedMiB: 1500, netRxBps: 50, netTxBps: 0 },
      { collectedAt: at(30_000), cpuPercent: 0, memoryUsedMiB: 1600, netRxBps: 0, netTxBps: 10 },
    ] },
  ])
  assert.deepEqual(calls.filter(call => call.collection === 'container_stats').map(call => call.system), [vm.systemId, app.systemId])
  assert.equal(statuses(face.items).postgresql, undefined)
  assert.deepEqual(statuses(face.items).minio, ['unknown'])
  const { body: renamed } = await request('/abis-admin/monitor/hosts')
  assert.deepEqual(renamed.hosts.slice(0, 2).map(host => host.displayName), faceInstances.map(i => i.displayName))
  assert.deepEqual(renamed.hosts.slice(0, 2).map(host => host.ip), faceInstances.map(i => i.ip))
  assert.deepEqual(faceInstances.map(i => i.ip), [vm.ip, app.ip])
  assert.equal(face.items.find(item => item.serviceId === 'minio').instances[0].ip, undefined)
  assert.equal(renamed.hosts[0].group, 'algorithm')
  pass('two configured hosts keep their order, exact names, source timestamps, explicit zeros, and network directions')

  const { body: gatewayHistory } = await request(health + '?serviceId=gateway')
  assert.deepEqual(gatewayHistory.trend.history[0].points.map(({ collectedAt, netRxBps, netTxBps }) => [collectedAt, netRxBps, netTxBps]), [
    [at(150_000), 12, 0],
    [at(90_000), 512 * 1024, 1536 * 1024],
    [at(30_000), 0, 0],
  ])
  pass('container samples use byte rates, legacy MiB/s, or the Hub zero fallback without filling absent samples')

  failedHostHistory = true
  const { status: hostStatus, body: hostResources } = await request('/abis-admin/monitor/hosts?range=12h')
  assert.equal(hostStatus, 200)
  assert.deepEqual(hostResources.items.map(item => [item.id, item.connectionStatus, Boolean(item.historyError)]), [
    [vm.hostId, 'offline', false], [app.hostId, 'online', true],
  ])
  assert.ok(hostResources.items.every(item => item.connectionError === undefined))
  failedHostHistory = false
  failedHostConnection = true
  const { body: missingConnection } = await request('/abis-admin/monitor/hosts')
  assert.deepEqual(missingConnection.items.map(item => [item.id, item.connectionStatus, Boolean(item.connectionError)]), [
    [vm.hostId, 'unknown', true], [app.hostId, 'online', false],
  ])
  failedHostConnection = false
  pass('configured host IPs match the instances and an unreadable connection is separate from an offline host or failed history')

  calls.length = 0
  const requested = Object.keys(expectedRanges)
  const responses = await Promise.all(requested.map(range => request(`${health}?serviceId=face&range=${range}`)))
  for (const [index, { status, body }] of responses.entries()) {
    const range = requested[index]
    assert.equal(status, 200)
    assert.equal(body.trend.range, range)
    assert.equal(body.trend.serviceId, 'face')
    assert.ok(Number.isFinite(Date.parse(body.trend.windowEnd)))
    assert.deepEqual(body.items, face.items)
    const points = body.trend.history.find(instance => instance.hostId === app.hostId).points
    assert.deepEqual(points.map(point => point.cpuPercent), range === '1h' ? [1.3, 0] : [40, 1.3, 0])
  }
  assert.deepEqual(calls.filter(call => call.collection === 'container_stats')
    .map(call => call.url.searchParams.get('filter').match(/type = "([^"]+)"/)?.[1]).sort(),
  Object.values(expectedRanges).flatMap(([type]) => [type, type]).sort())
  calls.length = 0
  const stateOnly = await request(health + '?range=1w')
  assert.equal(stateOnly.body.trend, undefined)
  assert.ok(calls.every(call => call.collection !== 'container_stats'))
  assert.equal((await request(health + '?serviceId=face&range=7d')).status, 400)
  assert.equal((await request(health + '?serviceId=face&range=1h&range=1w')).status, 400)
  pass('five concurrent ranges use their own Beszel type and UTC window while status remains current')

  changedStatuses = true
  failedHistory = true
  const failed = await request(health + '?serviceId=face')
  assert.equal(failed.status, 200)
  assert.equal(failed.body.trend.failed, true)
  assert.equal(failed.body.trend.history[0].failed, true)
  assert.deepEqual(failed.body.trend.history.map(h => h.points.length), [0, 2])
  assert.deepEqual(statuses(failed.body.items), {
    face: ['abnormal', 'unknown'], 'abis-system': ['unknown'], gateway: ['abnormal'], fingerprint: ['unknown'], minio: ['unknown'],
  })
  calls.length = 0
  const { body: minio } = await request(health + '?serviceId=minio')
  assert.deepEqual(minio.trend.history, [{ hostId: placeholder.hostId, points: [] }])
  assert.ok(calls.every(call => call.collection !== 'container_stats'))
  assert.equal((await request(health + '?serviceId=unregistered')).status, 400)
  assert.equal((await request(health + '?serviceId=face&serviceId=gateway')).status, 400)
  assert.equal((await request(health, { method: 'POST' })).status, 405)
  assert.equal((await request(health, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)
  pass('null names add no instances; named instances with no system, no matching record or stale status stay unknown, and stopped containers stay abnormal')

  failedStatus = vm.systemId
  const { body: statusFailure } = await request(health)
  assert.equal(statusFailure.statusError, undefined)
  assert.deepEqual(statuses(statusFailure.items), {
    face: ['unknown', 'unknown'], 'abis-system': ['unknown'], gateway: ['abnormal'], fingerprint: ['unknown'], minio: ['unknown'],
  })
  pass('a failed lookup keeps the named instance unknown and leaves other container states independent')

  failedStatus = 'all'
  failedHistory = false
  const { body: unavailable } = await request(health + '?serviceId=face')
  assert.equal(unavailable.statusError, true)
  assert.ok(unavailable.items.every(item => item.instances.every(instance => instance.status === 'unknown')))
  assert.deepEqual(unavailable.trend.history, face.trend.history)
  pass('failed status lookups across all mapped hosts signal a page error while keeping the roster and any available trend')
} finally {
  globalThis.fetch = realFetch
  await rm(directory, { recursive: true })
}
