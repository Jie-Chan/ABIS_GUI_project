import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { DEFAULT_HOST_RESOURCE_RANGE, HOST_RESOURCE_RANGES } from '../../src/constants/hostResources.js'
import { MONITOR_HEALTH_PATH } from '../../src/constants/monitor.js'
import { serviceInstance, stubHostOverview, testHosts } from './host-overview-fixture.mjs'

const base = new URL(process.env.ABIS_PREVIEW_URL || 'http://127.0.0.1:5186').origin
const windowEnd = '2026-11-19T11:20:00.000Z'
const staleMessage = '监控数据暂未更新，当前显示 19:20:00 的数据。'
const point = (offsetSeconds, cpuPercent, memoryUsedMiB, netRxBps, netTxBps) => ({
  collectedAt: new Date(Date.parse(windowEnd) - offsetSeconds * 1000).toISOString(),
  cpuPercent, memoryUsedMiB, netRxBps, netTxBps,
})
const appPoints = [
  point(300, 16, 512, 10, 5), point(240, 22, 768, 12, 15),
  point(60, 0, 1024, 0, 7),
]
const algorithmPoints = [point(210, 11, 1638.4, 4, 5), point(150, 12, 2048, 0, 0), point(90, 13, 1700, 10, 15)]
const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--disable-features=OverlayScrollbar,OverlayScrollbars'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
page.setDefaultTimeout(10000)
const reads = [], errors = []
let mode = 'ready', deferredGateway, deferredRange, deferredRetry, faceCpu
let gatewayStatus = 'running'
const renamedHost = '算法节点 01'
const faceInstanceNames = ['人脸服务 01', '人脸服务东区 02', '人脸服务 03']
const fixtureHosts = testHosts.map(host => ({
  ...host,
  displayName: host.hostId === 'algorithm-vm-1' ? { ...host.displayName, 'zh-CN': renamedHost } : host.displayName,
  ip: host.hostId === 'algorithm-vm-2' ? undefined : host.ip,
  mapped: host.mapped || host.hostId.startsWith('algorithm-vm-'),
}))
const instance = (id, status) => serviceInstance(id, status, fixtureHosts)

const button = name => page.getByRole('button', { name, exact: true })
const service = id => page.locator(`[data-service="${id}"]`)
const toggle = id => service(id).locator('.service-toggle')
const detail = page.locator('#service-detail')
const summaryButton = (view, key) => view.locator('.summary-button[data-status="' + key + '"]')
const chart = title => page.getByRole('article', { name: title, exact: true })
const cpuTicks = () => chart('容器 CPU').locator('g.axis text').allTextContents()
const rangeSelect = page.getByRole('combobox', { name: '历史范围', exact: true })
const trendCharts = ['容器 CPU', '容器内存', '容器网络']
const rangePeaks = { '12h': 10, '24h': 0.1, '1w': 42, '30d': 120 }
const legend = () => page.locator('.metric-legend')
const tooltips = () => page.locator('.metric-tooltip')
const visibleIds = () => page.locator('[data-service]').evaluateAll(nodes => nodes.map(n => n.dataset.service))
const counts = () => page.locator('.status-overview .summary-count').allTextContents()
const settle = (view = page) => view.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
const go = path => page.evaluate(path => document.querySelector('#app').__vue_app__.config.globalProperties.$router.push(path), path)
const pass = name => console.log('PASS', name)
const highlightedServices = view => view.locator('.service-row.is-highlighted').evaluateAll(nodes => nodes.map(n => n.closest('[data-service]').dataset.service))
const highlightedInstances = view => view.locator('.instance-row.is-highlighted').evaluateAll(nodes => nodes.map(n => n.dataset.hostId))
const statusColors = view => view.locator('[data-service="face"] .state-count').evaluateAll(nodes => nodes.map(n => getComputedStyle(n).color))
const mixedColors = ['rgb(11, 116, 78)', 'rgb(181, 42, 53)', 'rgb(84, 91, 102)']
const instanceToggleBox = view => view.locator('#service-detail .instance-toggle').evaluate(button => {
  const { x, y, width, height } = button.getBoundingClientRect()
  const header = button.closest('.monitor-detail-header').getBoundingClientRect()
  return { x: x - header.x, y: y - header.y, width, height }
})

const desktopGeometry = () => page.evaluate(() => {
  const scroller = document.querySelector('.service-detail-content')
  const panel = document.querySelector('.service-detail').getBoundingClientRect()
  const scrollerRect = scroller.getBoundingClientRect()
  const plots = [...scroller.querySelectorAll('.metric-frame svg')].map(node => node.getBoundingClientRect())
  const charts = scroller.querySelector('.service-trends').getBoundingClientRect()
  const boxes = [...document.querySelectorAll('.primary-navigation, .status-overview, .service-group, .service-row, .service-detail')]
    .map(node => {
      const { left, top, width, height } = node.getBoundingClientRect()
      return [left, top + window.scrollY, width, height]
    })
  return {
    boxes,
    bottomSpace: innerHeight - panel.bottom - window.scrollY,
    gutter: scroller.offsetWidth - scroller.clientWidth,
    scrolling: scroller.scrollHeight > scroller.clientHeight,
    plotHeights: plots.map(plot => plot.height),
    plotTops: plots.map(plot => plot.top),
    chartBottomGap: scrollerRect.bottom - charts.bottom - parseFloat(getComputedStyle(scroller).paddingBottom),
  }
})

async function login(view) {
  await view.goto(base + '/login')
  await view.getByLabel('用户名', { exact: true }).fill('admin')
  await view.getByLabel('密码', { exact: true }).fill('admin123')
  await view.getByRole('button', { name: '登录', exact: true }).click()
  await view.locator('.service-card').last().waitFor()
}

function supplyHealth(route) {
  const params = new URL(route.request().url()).searchParams
  const id = params.get('serviceId')
  const range = params.get('range') ?? DEFAULT_HOST_RESOURCE_RANGE
  reads.push(id && range !== '1h' ? `${id}:${range}` : id)
  if (mode === 'status-failure') return route.fulfill({ status: 502, json: { message: 'Unavailable' } })
  const statusError = mode === 'source-failure'
  const items = mode === 'no-services' ? [] : [
    { serviceId: 'face', instances: [
      instance('app-1', 'running'),
      { ...instance('algorithm-vm-1', mode === 'trend-failure' ? 'normal' : 'abnormal'), instanceDisplayName: { 'zh-CN': faceInstanceNames[1] } },
      instance('algorithm-vm-2', 'unknown'),
    ] },
    { serviceId: 'abis-system', instances: [instance('app-1', 'normal')] },
    { serviceId: 'gateway', instances: [instance('app-1', gatewayStatus)] },
  ]
  if (mode === 'no-system') items.splice(items.findIndex(item => item.serviceId === 'abis-system'), 1)
  if (mode === 'healthy' || mode === 'no-system') {
    for (const instance of items[0].instances.slice(1)) instance.status = 'normal'
  }
  if (statusError) {
    for (const item of items) for (const instance of item.instances) instance.status = 'unknown'
  }
  const points = {
    'app-1': id === 'face' ? appPoints : [point(60, 66, 999, 512, 2048), point(30, 99, 999, 512, 2048)],
    'algorithm-vm-1': algorithmPoints,
  }
  if (mode === 'three-instance-samples') points['algorithm-vm-2'] = [point(74, 9, 700, 2, 3)]
  if (id === 'face' && faceCpu) {
    points['app-1'] = appPoints.map((sample, index) => ({ ...sample, cpuPercent: faceCpu[0][index] }))
    points['algorithm-vm-1'] = algorithmPoints.map((sample, index) => ({ ...sample, cpuPercent: faceCpu[1][index] }))
  }
  if (range !== '1h') {
    const interval = HOST_RESOURCE_RANGES[range].intervalMs / 1000
    const peak = rangePeaks[range] + (id === 'gateway' ? 20 : 0)
    points['app-1'] = [point(5 * interval, peak, 1200, 14, 8), point(4 * interval, 0, 1200, 0, 0),
      point(2 * interval, peak / 2, 1200, 7, 12), point(interval, peak / 2, 1200, 5, 9)]
    points['algorithm-vm-1'] = []
  }
  const fullFailure = mode === 'trend-failure' || statusError
  const failed = fullFailure || mode === 'partial-failure'
  const instances = items.find(item => item.serviceId === id)?.instances ?? []
  const trend = id ? { serviceId: id, range: mode === 'range-mismatch' ? '1h' : range, windowEnd, history: instances.map(i => {
    const instanceFailed = fullFailure || (mode === 'partial-failure' && i.hostId === 'algorithm-vm-1')
    return { hostId: i.hostId, points: instanceFailed || mode === 'empty' ? [] : points[i.hostId] ?? [], ...(instanceFailed ? { failed: true } : {}) }
  }), ...(failed ? { failed } : {}) } : undefined
  const fetchedAt = statusError ? '2026-11-19T11:21:00.000Z' : windowEnd
  const reply = () => route.fulfill({ json: { fetchedAt, items, trend, statusError } })
  if (id === 'gateway' && deferredGateway) return deferredGateway.promise.then(reply)
  if (id === 'face' && range === '30d' && deferredRange) return deferredRange.promise.then(reply)
  if (deferredRetry) return deferredRetry.promise.then(reply)
  return reply()
}

await stubHostOverview(page, base, fixtureHosts)
await page.route(url => url.origin === base && url.pathname === MONITOR_HEALTH_PATH, supplyHealth)
page.on('pageerror', e => errors.push(e.message))

try {
  await page.clock.install()
  await login(page)
  await chart('容器 CPU').locator('.metric-line').first().waitFor()
  assert.deepEqual(reads, [null, 'face'])
  assert.deepEqual(await counts(), ['3', '2', '1', '0'])
  assert.deepEqual(await visibleIds(), ['abis-system', 'gateway', 'face', 'fingerprint', 'postgresql', 'minio'])
  const groupPanels = page.locator('.service-groups > .service-group.monitor-panel')
  assert.deepEqual(await groupPanels.locator('.service-group-label').allTextContents(), ['应用服务', '算法服务', '数据存储'])
  assert.ok(await groupPanels.evaluateAll(nodes => nodes.every((node, index) => index === 0
    || node.getBoundingClientRect().left - nodes[index - 1].getBoundingClientRect().right >= 12)))
  assert.equal(await page.locator('.monitor-summary .summary-feedback').count(), 0)
  assert.equal(await toggle('face').getAttribute('aria-pressed'), 'true')
  assert.equal(await detail.locator('.monitor-detail-header h2').innerText(), '人脸服务')
  assert.equal(await service('face').locator('.service-status').innerText(), '部分异常')
  assert.equal(await service('gateway').locator('.service-status').innerText(), '正常')
  assert.equal(await service('gateway').locator('.service-count').innerText(), '1/1')
  for (const id of ['fingerprint', 'postgresql', 'minio']) {
    assert.equal(await service(id).locator('.service-count').textContent(), '0/0')
    assert.equal(await service(id).getByRole('button').count(), 0)
    assert.equal(await service(id).locator('.service-row').getAttribute('aria-pressed'), null)
  }
  assert.deepEqual(await statusColors(page), mixedColors)
  assert.deepEqual((await service('face').locator('.state-count').allTextContents()).map(label => label.replace('·', '').trim()), ['1 正常', '1 异常', '1 未知'])
  assert.ok((await service('face').locator('.state-separator').evaluateAll(nodes => nodes.map(n => getComputedStyle(n).color)))
    .every(color => color === mixedColors[2]))
  assert.equal(await rangeSelect.inputValue(), '1h')
  assert.deepEqual(await rangeSelect.locator('option').evaluateAll(options => options.map(option => option.value)), ['1h', '12h', '24h', '1w', '30d'])
  assert.deepEqual(reads, [null, 'face'])
  assert.deepEqual(await counts(), ['3', '2', '1', '0'])
  assert.deepEqual(await detail.locator('.instance-state').allTextContents(), ['正常', '异常', '未知'])
  assert.deepEqual(await detail.getByRole('link').evaluateAll(links => links.map(l => l.getAttribute('href'))), [
    '/host-resources?hostId=app-1', '/host-resources?hostId=algorithm-vm-1', '/host-resources?hostId=algorithm-vm-2',
  ])
  assert.deepEqual(await detail.locator('.instance-name').allTextContents(), faceInstanceNames)
  for (const host of fixtureHosts.filter(host => ['app-1', 'algorithm-vm-1'].includes(host.hostId))) {
    const row = detail.locator('[data-host-id="' + host.hostId + '"]')
    assert.equal(await row.locator('.instance-ip').innerText(), host.ip)
    const link = await row.getByRole('link').boundingBox()
    const name = await row.locator('.instance-name').boundingBox()
    const ip = await row.locator('.instance-ip').boundingBox()
    assert.equal(link.height, 44)
    assert.ok(ip.x > name.x + name.width)
    assert.ok(ip.y < name.y + name.height && name.y < ip.y + ip.height)
    assert.equal(await row.locator('a, button').count(), 1)
    const action = row.locator('.instance-action')
    const statusBox = await row.locator('.instance-state').boundingBox()
    const actionBox = await action.boundingBox()
    assert.equal(actionBox.x - statusBox.x - statusBox.width, 12)
    assert.equal(statusBox.y + statusBox.height / 2, actionBox.y + actionBox.height / 2)
    assert.equal((await action.innerText()).trim(), '查看主机')
    assert.equal(await action.locator('svg').getAttribute('aria-hidden'), 'true')
    assert.deepEqual(await action.evaluate(node => {
      const style = getComputedStyle(node)
      return {
        backgroundColor: style.backgroundColor,
        borderRadius: style.borderRadius,
        borderWidth: style.borderTopWidth,
        color: style.color,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        gap: style.columnGap,
        padding: style.padding,
      }
    }), {
      backgroundColor: 'rgb(235, 240, 253)',
      borderRadius: '5px',
      borderWidth: '0px',
      color: 'rgb(40, 83, 186)',
      fontSize: '12px',
      fontWeight: '600',
      gap: '6px',
      padding: '6px 9px',
    })
  }
  assert.equal(await detail.locator('[data-host-id="algorithm-vm-2"] .instance-ip').count(), 0)
  pass('absent services keep their noninteractive 0/0 rows and deployed services list their recorded instances')

  const rowPositions = () => page.locator('.service-row, .instance-row, .metric-card').evaluateAll(nodes => nodes.map(node => {
    const box = node.getBoundingClientRect()
    return [box.x, box.y + window.scrollY, box.width, box.height]
  }))
  await settle()
  const initialPositions = await rowPositions()
  const serviceIds = await visibleIds()
  for (const [name, serviceIdsToHighlight, instanceIdsToHighlight] of [
    ['abnormal', ['face'], ['algorithm-vm-1']],
    ['normal', ['abis-system', 'gateway'], ['app-1']],
    ['unknown', [], ['algorithm-vm-2']],
  ]) {
    await summaryButton(page, name).hover()
    assert.deepEqual(await highlightedServices(page), serviceIdsToHighlight)
    assert.deepEqual(await highlightedInstances(page), instanceIdsToHighlight)
    assert.equal(await page.locator('.service-row.is-dimmed').count(), serviceIds.length - serviceIdsToHighlight.length)
    assert.equal(await page.locator('.instance-row.is-dimmed').count(), 3 - instanceIdsToHighlight.length)
    assert.deepEqual(await visibleIds(), serviceIds)
    assert.deepEqual(await counts(), ['3', '2', '1', '0'])
    assert.deepEqual(await rowPositions(), initialPositions)
    assert.deepEqual(await statusColors(page), mixedColors)
    assert.equal(await toggle('face').getAttribute('aria-pressed'), 'true')
  }
  await summaryButton(page, 'all').hover()
  assert.equal(await page.locator('.is-highlighted, .is-dimmed').count(), 0)
  await summaryButton(page, 'abnormal').hover()
  await detail.locator('.monitor-detail-header h2').hover()
  assert.equal(await page.locator('.is-highlighted, .is-dimmed').count(), 0)
  assert.deepEqual(reads, [null, 'face'])
  pass('hover highlights services and individual instances in place, keeps charts and totals steady, and clears outside or over All')

  assert.equal(await legend().count(), 3)
  for (const title of ['容器 CPU', '容器内存', '容器网络']) {
    assert.deepEqual(await chart(title).locator('.metric-legend > span:not(.legend-unit)').allTextContents(), faceInstanceNames)
    const lines = chart(title).locator('g[data-series]')
    assert.deepEqual(await lines.evaluateAll(nodes => nodes.map(n => n.getAttribute('stroke'))), ['#275bd7', '#087e75', '#bf5b0a'])
    const first = lines.nth(0), second = lines.nth(1)
    assert.equal(await first.locator('.metric-line').count(), 1)
    assert.equal(await first.locator('circle').count(), 1)
    assert.equal(await second.locator('.metric-line').count(), 1)
    assert.equal(await chart(title).locator('.metric-area').count(), 2)
    const startX = async line => Number((await line.locator('.metric-line').getAttribute('d')).split(' ')[1])
    assert.ok(await startX(first) < await startX(second))
  }
  const cpu = chart('容器 CPU').locator('.metric-trend')
  const network = chart('容器网络').locator('.metric-trend')
  const plottedRate = await network.locator('svg').evaluate(svg => {
    const ticks = [...svg.querySelectorAll('g.axis')]
    const baseline = Number(ticks[0].querySelector('line').getAttribute('y1'))
    const ceiling = Number(ticks.at(-1).querySelector('line').getAttribute('y1'))
    const maxRate = parseFloat(ticks.at(-1).querySelector('text').textContent)
    const latest = Number(svg.querySelector('[data-series="instance-0"] circle').getAttribute('cy'))
    return Math.round((baseline - latest) / (baseline - ceiling) * maxRate)
  })
  assert.equal(plottedRate, appPoints.at(-1).netRxBps + appPoints.at(-1).netTxBps)
  await cpu.focus()
  assert.deepEqual(await chart('容器 CPU').locator('.tooltip-reading strong').allTextContents(), ['0%', '13%', '—'])
  const memory = chart('容器内存')
  await memory.locator('.metric-trend').focus()
  assert.deepEqual(await memory.locator('.tooltip-reading strong').allTextContents(), ['1 GiB', '1.66 GiB', '—'])
  assert.ok(await memory.locator('.tooltip-reading').evaluateAll(rows => rows.every(row => {
    const label = row.querySelector('span')
    return label.offsetHeight <= row.querySelector('strong').offsetHeight && label.scrollWidth <= label.clientWidth
  })))
  await network.focus()
  assert.deepEqual(await chart('容器网络').locator('.tooltip-reading > span').allTextContents(),
    faceInstanceNames.flatMap(name => [`${name} 接收`, `${name} 发送`]))
  assert.deepEqual(await chart('容器网络').locator('.tooltip-reading strong').allTextContents(), ['0 B/s', '7 B/s', '10 B/s', '15 B/s', '—', '—'])
  await network.press('ArrowLeft')
  assert.equal(await chart('容器网络').locator('time').getAttribute('datetime'), algorithmPoints[2].collectedAt)
  assert.deepEqual(await chart('容器网络').locator('.tooltip-reading strong').allTextContents(), ['0 B/s', '7 B/s', '10 B/s', '15 B/s', '—', '—'])
  await network.press('ArrowLeft')
  assert.deepEqual(await chart('容器网络').locator('.tooltip-reading strong').allTextContents(), ['—', '—', '0 B/s', '0 B/s', '—', '—'])
  pass('series show service instance names, independent times, matching colors, and both network directions including explicit zero')

  await summaryButton(page, 'all').click()
  const gatewayRequest = page.waitForRequest(r => r.url().endsWith('?serviceId=gateway'))
  // Keep a slow response alive after the view cancels the selection.
  await page.evaluate(async () => {
    const api = (await import('/src/api/index.js')).default
    const read = api.getHealth
    api.getHealth = args => args.serviceId === 'gateway' || args.range === '30d'
      ? read({ serviceId: args.serviceId, range: args.range }) : read(args)
  })
  deferredGateway = Promise.withResolvers()
  await toggle('gateway').click()
  await gatewayRequest
  assert.equal(await toggle('face').getAttribute('aria-pressed'), 'false')
  const response = page.waitForResponse(r => r.url().endsWith('?serviceId=face'))
  await toggle('face').click()
  await response
  const delayed = page.waitForResponse(r => r.url().endsWith('?serviceId=gateway'))
  deferredGateway.resolve()
  await delayed
  deferredGateway = undefined
  await settle()
  assert.equal(await toggle('gateway').getAttribute('aria-pressed'), 'false')
  assert.equal(await toggle('face').getAttribute('aria-pressed'), 'true')
  await cpu.focus()
  assert.deepEqual(await chart('容器 CPU').locator('.tooltip-reading strong').allTextContents(), ['0%', '13%', '—'])
  assert.deepEqual(reads.slice(-2), ['gateway', 'face'])
  pass('a delayed response from an earlier service selection cannot replace the current chart or instance details')

  async function pollFace() {
    const response = page.waitForResponse(r => r.url().endsWith('?serviceId=face'))
    await page.clock.fastForward(60000)
    await response
    await settle()
  }
  mode = 'partial-failure'
  await pollFace()
  await page.getByText('读取容器趋势失败', { exact: true }).waitFor()
  assert.equal(await page.locator('.service-detail .monitor-retry').count(), 1)
  assert.equal(await page.locator('.monitor-summary .monitor-retry').count(), 0)
  assert.equal(await chart('容器 CPU').locator('[data-series="instance-1"] .metric-line').count(), 1)
  assert.deepEqual(await counts(), ['3', '2', '1', '0'])

  mode = 'trend-failure'
  await pollFace()
  await page.getByText('读取容器趋势失败', { exact: true }).waitFor()
  assert.deepEqual(reads.slice(-1), ['face'])
  assert.deepEqual(await counts(), ['3', '2', '0', '1'])
  assert.deepEqual(await detail.locator('.instance-state').allTextContents(), ['正常', '正常', '未知'])
  assert.equal(await chart('容器 CPU').locator('.metric-line').count(), 2)
  mode = 'empty'
  await button('重试').click()
  await chart('容器 CPU').getByText('该时段暂无数据', { exact: true }).waitFor()
  assert.equal(await page.getByText('该时段暂无数据', { exact: true }).count(), 3)
  assert.equal(await page.getByText('读取容器趋势失败', { exact: true }).count(), 0)
  mode = 'status-failure'
  await pollFace()
  await page.getByText(staleMessage, { exact: true }).waitFor()
  assert.deepEqual(await counts(), ['3', '0', '0', '3'])
  assert.equal(reads.at(-1), 'face')
  mode = 'ready'
  await button('重试').click()
  await page.locator('.monitor-summary .summary-feedback').waitFor({ state: 'detached' })
  assert.deepEqual(await counts(), ['3', '2', '1', '0'])
  pass('polling reads the selected trend, status stays live after history errors, and retry distinguishes empty and unavailable data')

  let previousPlotHeight = 0
  for (const [width, height] of [[1440, 900], [1920, 1080], [1280, 360]]) {
    await page.setViewportSize({ width, height })
    await settle()
    const before = await desktopGeometry()
    assert.ok(before.gutter > 0)
    assert.equal(new Set(before.plotHeights).size, 1)
    assert.equal(new Set(before.plotTops).size, 1)
    assert.ok(before.plotHeights[0] >= 160)
    if (height >= 900) {
      assert.equal(before.bottomSpace, 48)
      if (before.scrolling) {
        assert.equal(before.plotHeights[0], 160)
      } else {
        assert.ok(Math.abs(before.chartBottomGap) < 1)
      }
      assert.ok(before.plotHeights[0] > previousPlotHeight, `${width}×${height}: ${before.plotHeights[0]} px plot height`)
      previousPlotHeight = before.plotHeights[0]
    }
    if (height === 360) assert.ok(before.scrolling)
    await toggle('gateway').click()
    await detail.locator('.metric-card').last().waitFor()
    await settle()
    const switched = await desktopGeometry()
    assert.deepEqual(switched.boxes, before.boxes)
    assert.equal(switched.gutter, before.gutter)
    assert.equal(new Set(switched.plotHeights).size, 1)
    if (height >= 900) assert.ok(Math.abs(switched.chartBottomGap) < 1)
    await toggle('face').click()
    await chart('容器 CPU').locator('.metric-line').first().waitFor()
    await settle()
    assert.deepEqual((await desktopGeometry()).boxes, before.boxes)
    if (before.scrolling) {
      const reached = await detail.locator('.service-detail-content').evaluate(scroller => {
        scroller.scrollTop = scroller.scrollHeight
        return scroller.scrollTop > 0 && scroller.querySelector('.metric-card:last-child').getBoundingClientRect().bottom
          <= scroller.getBoundingClientRect().bottom + 1
      })
      assert.ok(reached)
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  assert.equal(await page.getByRole('heading', { name: '服务状态', exact: true }).count(), 0)
  pass('the three plotting areas fill the desktop detail panel equally, keep stable card positions and scroll at low heights')

  const low = [[0.06, 0.08, 0.10], [0.06, 0.07, 0.09]]
  const smaller = [[0.02, 0.03, 0.05], [0.03, 0.04, 0.06]]
  const high = [[5, 8, 9], [5, 7.5, 10]]
  const openFace = async values => {
    faceCpu = values
    const response = page.waitForResponse(r => r.url().endsWith('?serviceId=face'))
    await toggle('face').click()
    await response
    await settle()
  }
  const selectSystem = async () => {
    const response = page.waitForResponse(r => r.url().endsWith('?serviceId=abis-system'))
    await toggle('abis-system').click()
    await response
    await settle()
  }
  const pollCpu = async values => {
    faceCpu = values
    await pollFace()
  }
  await selectSystem()
  await openFace(low)
  assert.deepEqual(await cpuTicks(), ['0%', '0.05%', '0.10%', '0.15%'])
  await cpu.focus()
  assert.deepEqual(await chart('容器 CPU').locator('.tooltip-reading strong').allTextContents(), ['0.1%', '0.09%', '—'])
  await pollCpu(smaller)
  assert.deepEqual(await cpuTicks(), ['0%', '0.05%', '0.10%', '0.15%'])
  await pollCpu(high)
  assert.deepEqual(await cpuTicks(), ['0%', '2.5%', '5%', '7.5%', '10%', '12.5%'])
  await pollCpu(low)
  assert.deepEqual(await cpuTicks(), ['0%', '2.5%', '5%', '7.5%', '10%', '12.5%'])
  await selectSystem()
  await openFace(low)
  assert.deepEqual(await cpuTicks(), ['0%', '0.05%', '0.10%', '0.15%'])
  await selectSystem()
  await openFace([[0, 0, 0], [0, 0, 0]])
  assert.deepEqual(await cpuTicks(), ['0%', '0.05%', '0.10%', '0.15%'])
  const zero = await chart('容器 CPU').locator('.metric-line').first().getAttribute('d')
  const y = (await chart('容器 CPU').locator('g.axis line').first().getAttribute('y1'))
  assert.ok(zero.match(/[-\d.]+/g).filter((_, index) => index % 2 === 1).every(value => value === y))
  await selectSystem()
  await openFace([[null, -1, null], [null, null, null]])
  await chart('容器 CPU').getByText('该时段暂无数据', { exact: true }).waitFor()
  assert.deepEqual(await cpuTicks(), [])
  assert.equal(await chart('容器 CPU').locator('.metric-line').count(), 0)
  await selectSystem()
  faceCpu = undefined
  pass('CPU uses a shared fractional or high axis, grows on overflow, resets on reopening, and distinguishes zero from missing data')

  const matchesTrend = (url, id, range) => {
    const request = new URL(url)
    return request.pathname === MONITOR_HEALTH_PATH && request.searchParams.get('serviceId') === id
      && (request.searchParams.get('range') ?? '1h') === range
  }
  const readTrend = async (id, range, action) => {
    const pending = page.waitForResponse(response => matchesTrend(response.url(), id, range))
    await action()
    await pending
    await settle()
  }
  const switchRange = (range, id = 'face') => readTrend(id, range, () => rangeSelect.selectOption(range))
  await openFace(low)
  for (const range of ['12h', '24h', '1w', '30d']) {
    await cpu.focus()
    assert.equal(await chart('容器 CPU').locator('.metric-tooltip').count(), 1)
    await switchRange(range)
    assert.equal(await tooltips().count(), 0)
    assert.equal(await rangeSelect.inputValue(), range)
    const axisLabels = await chart('容器 CPU').locator('text.axis').allTextContents()
    for (const title of trendCharts) {
      assert.deepEqual(await chart(title).locator('text.axis').allTextContents(), axisLabels)
      assert.equal(await chart(title).locator('.metric-line').count(), 2)
      assert.ok(await chart(title).locator('svg').evaluate(svg => {
        const firstX = Number(svg.querySelector('.metric-line').getAttribute('d').split(' ')[1])
        const axis = svg.querySelector('g.axis line')
        return firstX > (Number(axis.getAttribute('x1')) + Number(axis.getAttribute('x2'))) / 2
      }))
    }
    if (range === '12h') assert.deepEqual(await cpuTicks(), ['0%', '2.5%', '5%', '7.5%', '10%', '12.5%'])
    if (range === '24h') {
      assert.deepEqual(await cpuTicks(), ['0%', '0.05%', '0.10%', '0.15%'])
      assert.equal(await chart('容器 CPU').locator('text.axis').first().locator('tspan').count(), 2)
    }
  }
  pass('all five selections share the time axis, use the selected sampling interval for gaps, leave the unused window empty and reset CPU scale')

  mode = 'trend-failure'
  await switchRange('24h')
  assert.deepEqual(await cpuTicks(), ['0%', '0.05%', '0.10%', '0.15%'])
  assert.deepEqual(await counts(), ['3', '2', '0', '1'])
  await readTrend('gateway', '24h', () => toggle('gateway').click())
  assert.equal(await rangeSelect.inputValue(), '24h')
  assert.equal(await chart('容器 CPU').locator('.metric-line').count(), 0)
  mode = 'ready'
  await readTrend('gateway', '24h', () => button('重试').click())
  assert.equal(await chart('容器 CPU').locator('.metric-line').count(), 2)
  await readTrend('gateway', '24h', () => page.clock.fastForward(60000))
  assert.equal(await page.getByText('读取容器趋势失败', { exact: true }).count(), 0)
  mode = 'range-mismatch'
  await readTrend('face', '24h', () => toggle('face').click())
  await page.getByText('读取容器趋势失败', { exact: true }).waitFor()
  assert.deepEqual(await cpuTicks(), ['0%', '0.05%', '0.10%', '0.15%'])
  mode = 'ready'
  await readTrend('face', '24h', () => button('重试').click())

  const savedLines = await chart('容器 CPU').locator('.metric-line').evaluateAll(lines => lines.map(line => line.getAttribute('d')))
  const headerRetry = page.locator('.monitor-summary .monitor-retry')
  for (const failureMode of ['source-failure', 'status-failure']) {
    mode = failureMode
    await readTrend('face', '24h', () => page.clock.fastForward(60000))
    await headerRetry.waitFor()
    await page.getByText(staleMessage, { exact: true }).waitFor()
    assert.equal(await button('重试').count(), 1)
    assert.equal(await page.locator('.service-detail .monitor-feedback.is-error').count(), 0)
    assert.deepEqual(await counts(), ['3', '0', '0', '3'])
    assert.deepEqual(await chart('容器 CPU').locator('.metric-line').evaluateAll(lines => lines.map(line => line.getAttribute('d'))), savedLines)
  }
  const retryBounds = await headerRetry.boundingBox()
  mode = 'ready'
  deferredRetry = Promise.withResolvers()
  await readTrend('face', '24h', async () => {
    await headerRetry.click()
    await button('重试中…').waitFor()
    assert.equal(await headerRetry.isDisabled(), true)
    assert.deepEqual(await headerRetry.boundingBox(), retryBounds)
    deferredRetry.resolve()
  })
  deferredRetry = undefined
  assert.equal(await headerRetry.count(), 0)
  assert.equal(await toggle('face').getAttribute('aria-pressed'), 'true')
  assert.equal(await rangeSelect.inputValue(), '24h')
  pass('whole-page failure offers one stable header retry while keeping the previous trend and selection')

  deferredRange = Promise.withResolvers()
  const queued = page.waitForRequest(request => matchesTrend(request.url(), 'face', '30d'))
  await rangeSelect.selectOption('30d')
  await queued
  await switchRange('12h')
  await readTrend('gateway', '12h', () => toggle('gateway').click())
  const gatewayAxes = await cpuTicks()
  await cpu.focus()
  const gatewayTooltip = await chart('容器 CPU').locator('.metric-tooltip').innerText()
  const late = page.waitForResponse(response => matchesTrend(response.url(), 'face', '30d'))
  deferredRange.resolve()
  await late
  deferredRange = undefined
  await settle()
  assert.equal(await rangeSelect.inputValue(), '12h')
  assert.deepEqual(await cpuTicks(), gatewayAxes)
  assert.equal(await chart('容器 CPU').locator('.metric-tooltip').innerText(), gatewayTooltip)
  const beforeRepeatedSelection = reads.length
  await toggle('gateway').click()
  await settle()
  assert.equal(reads.length, beforeRepeatedSelection)
  await readTrend('face', '12h', () => toggle('face').click())
  assert.equal(await rangeSelect.inputValue(), '12h')
  await switchRange('1h')
  await selectSystem()
  pass('range and service switching discard late or mismatched data, retry and polling keep the range, and failures only restore matching snapshots')

  await readTrend('gateway', '1h', () => toggle('gateway').click())
  for (const [state, status, label, color, expected] of [
    ['running', 'normal', '正常', 'rgb(11, 116, 78)', ['3', '2', '1', '0']],
    ['abnormal', 'abnormal', '异常', 'rgb(181, 42, 53)', ['3', '1', '2', '0']],
    ['unknown', 'unknown', '未知', 'rgb(84, 91, 102)', ['3', '1', '1', '1']],
  ]) {
    gatewayStatus = state
    await readTrend('gateway', '1h', () => page.clock.fastForward(60000))
    const badge = service('gateway').locator('.service-status')
    assert.equal(await badge.innerText(), label)
    assert.equal(await badge.getAttribute('data-status'), status)
    assert.equal(await badge.evaluate(node => getComputedStyle(node).color), color)
    const instanceTag = detail.locator('.instance-state')
    assert.equal(await instanceTag.innerText(), label)
    assert.equal(await instanceTag.evaluate(node => getComputedStyle(node).color), color)
    assert.deepEqual(await counts(), expected)
  }
  gatewayStatus = 'running'
  await go('/applicants')
  await go('/monitor')
  const fullRowLink = detail.getByRole('link', { name: '查看主机 ' + renamedHost, exact: true })
  const rowWidth = (await fullRowLink.boundingBox()).width
  await fullRowLink.click({ position: { x: Math.round(rowWidth / 2), y: 12 } })
  await page.waitForURL('**/host-resources?hostId=algorithm-vm-1')
  assert.equal(await page.locator('.host-layout-header h2').innerText(), renamedHost)
  assert.equal(await page.locator('.host-layout-header .host-ip').innerText(), fixtureHosts.find(host => host.hostId === 'algorithm-vm-1').ip)
  await go('/monitor')
  pass('the Gateway displays a green normal status while running, and configured names and IPs match on both sides of a host link')

  await page.evaluate(() => { document.documentElement.lang = 'en-US' })
  await toggle('gateway').click()
  await chart('容器 CPU').locator('.metric-line').waitFor()
  assert.equal(await legend().count(), 0)
  assert.equal(await chart('容器 CPU').locator('[data-series="instance-0"]').getAttribute('stroke'), '#275bd7')
  await detail.getByRole('link', { name: '查看主机 Application Server 01', exact: true }).press('Enter')
  await page.waitForURL('**/host-resources?hostId=app-1')
  assert.equal(await page.locator('[data-host-id="app-1"] .host-toggle').getAttribute('aria-pressed'), 'true')
  await go('/monitor')
  await toggle('face').waitFor()
  await detail.getByRole('link', { name: '查看主机 算法服务 VM2', exact: true }).getByText('查看主机', { exact: true }).click()
  await page.waitForURL('**/host-resources?hostId=algorithm-vm-2')
  assert.equal(await page.locator('[data-host-id="algorithm-vm-2"] .host-toggle').getAttribute('aria-pressed'), 'true')
  pass('whole-row links and their visible actions support mouse and keyboard and preserve localized host names')

  await go('/monitor')
  await toggle('face').waitFor()
  await chart('容器 CPU').locator('.metric-line').first().waitFor()
  await settle()
  mode = 'no-services'
  await page.clock.fastForward(60000)
  await page.waitForFunction(() => document.querySelectorAll('.service-count').length === 6
    && [...document.querySelectorAll('.service-count')].every(tag => tag.textContent === '0/0'))
  assert.deepEqual(await counts(), ['0', '0', '0', '0'])
  assert.equal(await page.locator('.instance-row, .metric-card').count(), 0)
  await detail.getByText('暂无服务实例', { exact: true }).waitFor()
  pass('when the response has no configured services, all cards show 0/0 and the detail displays an empty state')

  for (const [scenario, expected] of [['healthy', 'abis-system'], ['no-system', 'gateway']]) {
    await go('/applicants')
    mode = scenario
    await go('/monitor')
    await toggle(expected).waitFor()
    await page.waitForFunction(id => document.querySelector('[data-service="' + id + '"] button')?.getAttribute('aria-pressed') === 'true', expected)
    assert.equal(await rangeSelect.inputValue(), '1h')
    assert.equal(await service('face').locator('.service-status').innerText(), '正常')
    assert.equal(await service('face').locator('.service-count').innerText(), '3/3')
  }
  assert.deepEqual(errors, [])
  pass('running and healthy instances share one normal count, and service selection follows configured availability')

  await go('/applicants')
  mode = 'three-instance-samples'
  await go('/monitor')
  const networkSvg = chart('容器网络').locator('svg')
  const sample = networkSvg.locator('[data-series="instance-0"] circle').first()
  await sample.scrollIntoViewIfNeeded()
  const sampleBounds = await sample.boundingBox()
  await page.mouse.move(sampleBounds.x + sampleBounds.width / 2, sampleBounds.y + sampleBounds.height / 2)
  assert.deepEqual(await chart('容器网络').locator('.tooltip-reading strong').allTextContents(), ['0 B/s', '7 B/s', '10 B/s', '15 B/s', '2 B/s', '3 B/s'])
  assert.equal(await networkSvg.locator('circle[r="3"]').count(), 3)
  pass('one hover compares all three instances at their nearest samples and marks the actual times')

  const instanceList = detail.locator('#service-instance-list')
  const detailHeader = detail.locator('.monitor-detail-header')
  const instanceSummary = detailHeader.locator('#service-instance-counts')
  const collapseInstances = button('收起实例')
  const expandInstances = button('展开实例')
  assert.equal(await collapseInstances.getAttribute('aria-expanded'), 'true')
  const expandedToggleBox = await instanceToggleBox(page)
  const beforeCollapse = reads.length
  await collapseInstances.press('Enter')
  await expandInstances.waitFor()
  assert.equal(await expandInstances.getAttribute('aria-expanded'), 'false')
  assert.deepEqual(await instanceToggleBox(page), expandedToggleBox)
  assert.ok(await expandInstances.evaluate(node => document.activeElement === node))
  assert.equal(await expandInstances.getAttribute('aria-describedby'), 'service-instance-counts')
  assert.equal(await instanceList.isVisible(), false)
  const [titleBox, summaryBox, expandBox] = await Promise.all(
    [detailHeader.getByRole('heading'), instanceSummary, expandInstances].map(locator => locator.boundingBox()))
  assert.ok(titleBox.x + titleBox.width <= summaryBox.x && summaryBox.x + summaryBox.width <= expandBox.x)
  assert.ok(Math.abs(summaryBox.y + summaryBox.height / 2 - expandBox.y - expandBox.height / 2) <= 1)
  assert.equal(await instanceSummary.locator(':scope > span').first().innerText(), '3 个实例')
  assert.deepEqual((await instanceSummary.locator('.state-count').allTextContents()).map(text => text.replace('·', '').trim()),
    ['1 正常', '1 异常', '1 未知'])
  assert.deepEqual(await instanceSummary.locator('.state-count').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).color)), mixedColors)
  assert.equal(await detail.locator('.service-detail-content > :visible').count(), 1)
  assert.equal(await detail.locator('.service-detail-content > .service-trends').isVisible(), true)
  assert.equal(reads.length, beforeCollapse)
  await toggle('gateway').click()
  await chart('容器 CPU').locator('.metric-line').waitFor()
  assert.equal(await instanceSummary.count(), 0)
  assert.equal(await collapseInstances.count(), 0)
  assert.equal(await instanceList.getByRole('link').count(), 1)
  await toggle('face').click()
  await expandInstances.waitFor()
  await expandInstances.press('Enter')
  assert.equal(await instanceList.getByRole('link').count(), 3)
  assert.ok(await collapseInstances.evaluate(node => document.activeElement === node))
  assert.equal(await instanceSummary.count(), 0)
  assert.deepEqual(await instanceToggleBox(page), expandedToggleBox)
  pass('collapsed counts sit beside the service title while the toggle keeps its position and keyboard focus')

  mode = 'ready'
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'zh-CN' })
  mobile.setDefaultTimeout(10000)
  await mobile.route(url => url.origin === base && url.pathname === MONITOR_HEALTH_PATH, supplyHealth)
  await login(mobile)
  const mobileFace = mobile.locator('[data-service="face"] .service-toggle')
  await summaryButton(mobile, 'abnormal').tap()
  assert.deepEqual(await highlightedServices(mobile), ['face'])
  await mobileFace.tap()
  assert.equal(await mobileFace.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await highlightedInstances(mobile), ['algorithm-vm-1'])
  assert.equal(await summaryButton(mobile, 'abnormal').getAttribute('aria-pressed'), 'true')
  const mobileRange = mobile.getByRole('combobox', { name: '历史范围', exact: true })
  assert.equal(await mobileRange.inputValue(), '1h')
  assert.equal(await mobileRange.locator('option').count(), 5)
  const mobileHistory = mobile.waitForResponse(response => matchesTrend(response.url(), 'face', '24h'))
  await mobileRange.selectOption('24h')
  await mobileHistory
  assert.equal(await mobileRange.inputValue(), '24h')
  assert.ok(await mobileRange.evaluate(select => select.getBoundingClientRect().right <= innerWidth))
  await summaryButton(mobile, 'unknown').tap()
  assert.deepEqual(await highlightedServices(mobile), [])
  assert.deepEqual(await highlightedInstances(mobile), ['algorithm-vm-2'])
  assert.deepEqual(await statusColors(mobile), mixedColors)
  await summaryButton(mobile, 'all').tap()
  assert.equal(await mobile.locator('.is-highlighted, .is-dimmed').count(), 0)
  assert.equal(await mobileFace.getAttribute('aria-pressed'), 'true')
  assert.equal(await mobile.locator('.service-row').count(), 6)
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth
    && getComputedStyle(document.querySelector('.service-detail-content')).overflowY === 'visible'))
  assert.deepEqual(await mobile.locator('.status-overview .summary-count').allTextContents(), ['3', '2', '1', '0'])
  assert.ok(await mobile.locator('.service-trends .metric-card').evaluateAll(cards => cards.length === 3
    && cards.every((card, i) => i === 0 || card.getBoundingClientRect().top >= cards[i - 1].getBoundingClientRect().bottom)))
  pass('touch highlighting persists while opening a service and switches or clears without removing rows')

  const mobileHeader = mobile.locator('#service-detail .monitor-detail-header')
  for (const width of [390, 320]) {
    await mobile.setViewportSize({ width, height: 844 })
    await settle(mobile)
    const toggleBox = await instanceToggleBox(mobile)
    await mobile.getByRole('button', { name: '收起实例', exact: true }).tap()
    await mobileHeader.locator('#service-instance-counts').waitFor()
    assert.deepEqual(await instanceToggleBox(mobile), toggleBox)
    assert.ok(await mobileHeader.evaluate(header => {
      const { left, right } = header.getBoundingClientRect()
      return [...header.querySelectorAll('h2, .instance-summary, .instance-toggle, .history-range')].every(item => {
        const box = item.getBoundingClientRect()
        return box.left >= left && box.right <= right
      })
    }))
    await mobile.getByRole('button', { name: '展开实例', exact: true }).tap()
    assert.equal(await mobile.locator('#service-instance-list').getByRole('link').count(), 3)
    assert.deepEqual(await instanceToggleBox(mobile), toggleBox)
  }
  pass('320px and 390px mobile headers fit all controls and keep the toggle fixed when counts wrap')
} finally {
  await browser.close()
}
