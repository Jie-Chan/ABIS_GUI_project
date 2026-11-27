import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { sampleHost, stubHealth, testHosts } from './host-overview-fixture.mjs'

const base = new URL(process.env.ABIS_PREVIEW_URL || 'http://127.0.0.1:5186').origin
const out = process.env.ABIS_QA_OUTPUT_DIR || fileURLToPath(new URL('./qa-output/host-resources-fixtures/', import.meta.url))
await fs.mkdir(out, { recursive: true })
const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--disable-features=OverlayScrollbar,OverlayScrollbars'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce' })
page.setDefaultTimeout(10000)
const checks = [], measurements = [], errors = [], unexpectedReads = []
const path = '/abis-admin/monitor/hosts'
const host = sampleHost(testHosts[0])
const sample = (minute, cpuPercent, overrides = {}) => ({
  collectedAt: `2026-11-18T08:${minute}:41.000Z`, cpuPercent, memoryPercent: 37.69,
  cpuUserPercent: cpuPercent / 2, cpuSystemPercent: cpuPercent / 4, cpuIowaitPercent: 0.05,
  memoryCacheGiB: 15.53, swapUsedGiB: 6.19, swapTotalGiB: 8,
  memoryUsedGiB: 11.72, memoryTotalGiB: 31.09, diskPercent: 83.88, diskUsedGiB: 417.52, diskTotalGiB: 524.55,
  diskReadBps: 0, diskWriteBps: 206987, diskReadLatencyMs: 0.46, diskWriteLatencyMs: 1.09,
  netRxBps: 1048576, netTxBps: 1433, ...overrides,
})
let history = [
  sample(53, 1, { netTxBps: 0 }), sample(54, 2, {
    netTxBps: null, diskReadLatencyMs: null, cpuSystemPercent: null, cpuIowaitPercent: 0,
    memoryCacheGiB: 14.25, swapUsedGiB: 0,
  }),
  sample(57, 3, { netTxBps: 0.004, diskReadLatencyMs: null }), sample(58, 4),
  sample(59, 0, { diskReadLatencyMs: 0 }),
]
let windowEnd = new Date('2026-11-18T09:00:00Z')
let state = 'ready', reads = 0, failure, deferredRetry
let secondHostState = null
let catalogSize = testHosts.length
let extraHosts = []
const healthEndpoint = await stubHealth(page, base)
page.on('pageerror', error => errors.push(error.message))
const displayConfigUrls = new Set(['console-display', 'applicant-display', 'biometric-types'].map(name => base + '/config/' + name + '.json'))
const trackRequest = request => {
  if (['fetch', 'xhr'].includes(request.resourceType()) && request.url() !== base + path
    && !displayConfigUrls.has(request.url())
    && !request.url().startsWith(healthEndpoint)) unexpectedReads.push(request.url())
}
page.on('request', trackRequest)
const supplyHistory = async route => {
  assert.equal(route.request().method(), 'GET')
  reads++
  if (state === 'directory-failure') return route.fulfill({ status: 503, json: { message: 'Unavailable' } })
  const failed = state === 'failure'
  const points = state === 'empty' ? [] : history
  const item = failed
    ? { ...host, connectionStatus: 'unknown', connectionError: true, sample: null, history: [], sampleError: true, historyError: true }
    : { ...host, connectionStatus: 'online', sample: points.at(-1) ?? null, history: points }
  const hosts = testHosts.slice(0, catalogSize).map((entry, index) => index === 1 && secondHostState
    ? { ...entry, mapped: true } : entry).concat(extraHosts)
  const items = catalogSize ? [item] : []
  if (secondHostState && catalogSize > 1) {
    const secondHost = sampleHost(hosts[1])
    items.push({
      ...secondHost, connectionStatus: secondHostState === 'failed' ? 'unknown' : secondHostState,
      sample: secondHostState === 'online' ? points.at(-1) : null,
      history: secondHostState === 'online' ? points : [],
      ...(secondHostState === 'failed' ? { connectionError: true, sampleError: true, historyError: true } : {}),
    })
  }
  if (deferredRetry) await deferredRetry.promise
  await route.fulfill({ status: failed ? 502 : 200, json: { hosts, items }, headers: { Date: windowEnd.toUTCString() } })
}
await page.route(base + path, supplyHistory)

const button = name => page.getByRole('button', { name, exact: true })
const text = value => page.getByText(value, { exact: true })
const rows = page.locator('.host-roster [data-host-id]')
const row = id => page.locator('.host-roster [data-host-id="' + id + '"]')
const toggle = id => row(id).locator('.host-toggle')
const app = toggle(host.id)
const appRow = row(host.id)
const detail = page.locator('#host-detail')
const header = page.locator('.host-layout-header')
const hostState = detail.locator('.detail-collection.is-stale')
const counts = () => page.locator('.status-overview .summary-count').allTextContents()
const stateButton = key => page.locator('.summary-button[data-status="' + key + '"]')
const cards = page.locator('.metric-card')
const card = name => cards.filter({ has: page.getByRole('heading', { name, exact: true }) })
const latest = page.locator('.detail-collection time')
const pass = name => { checks.push(name); console.log('PASS', name) }
const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
const readAfter = async trigger => {
  const before = reads
  const response = page.waitForResponse(base + path)
  await trigger()
  await response
  await paint()
  assert.equal(reads, before + 1)
}
const poll = () => readAfter(() => page.clock.fastForward(60000))
const retry = () => readAfter(() => button('重试').click())
const go = async url => {
  await page.evaluate(path => document.querySelector('#app').__vue_app__.config.globalProperties.$router.push(path), url)
  await page.waitForURL(base + url)
}
const waitForLatest = time => page.waitForFunction(value => document.querySelector('.detail-collection time')?.dateTime === value, time)
const values = () => detail.locator('.host-metric-value').allTextContents()
const tips = chart => chart.locator('.metric-tooltip strong').allTextContents()
const paths = chart => chart.locator('.metric-line').evaluateAll(nodes => nodes.map(node => node.getAttribute('d')))
const shot = (name, options) => page.screenshot({ path: `${out}/${name}.png`, ...options })

async function desktopGeometry() {
  return page.evaluate(() => {
    const documentRect = element => {
      const box = element.getBoundingClientRect()
      return [box.left, box.top + window.scrollY, box.width, box.height]
    }
    const panels = [...document.querySelectorAll('.primary-navigation, .status-overview, .host-directory, .host-detail, .host-row')]
      .map(documentRect)
    const detail = document.querySelector('.host-detail-content')
    const bottom = documentRect(document.querySelector('.host-detail'))
    return {
      panels,
      gutter: detail.offsetWidth - detail.clientWidth,
      bottomSpace: innerHeight - bottom[1] - bottom[3],
    }
  })
}

try {
  await page.clock.install()
  await page.goto(`${base}/login`)
  await page.getByLabel('用户名', { exact: true }).fill('admin')
  await page.getByLabel('密码', { exact: true }).fill('admin123')
  await button('登录').click()
  await page.waitForURL('**/monitor')
  await page.locator('.service-card').last().waitFor()
  assert.deepEqual(await counts(), ['3', '2', '1', '0'])
  assert.equal(reads, 0)
  await stateButton('abnormal').hover()
  assert.equal(await page.locator('[data-service="face"] .service-toggle.is-highlighted').count(), 1)
  await page.locator('.service-detail .instance-row[data-host-id="app-1"]').getByRole('link', { name: '查看主机 ' + host.name, exact: true }).click()
  await page.waitForURL('**/host-resources?hostId=app-1')
  await detail.getByText('83.88%', { exact: true }).waitFor()
  assert.deepEqual(await counts(), ['8', '1', '0', '7'])
  assert.equal(await app.getAttribute('aria-pressed'), 'true')
  assert.equal(await stateButton('normal').locator('span').innerText(), '在线')
  assert.equal(await appRow.locator('.host-status').innerText(), '在线')
  assert.equal(reads, 1)
  await go('/host-resources?hostId=app-2')
  await text('该主机尚未接入监控').waitFor()
  assert.equal(await toggle('app-2').getAttribute('aria-pressed'), 'true')
  assert.equal(await row('app-2').locator('.host-status').innerText(), '未接入')
  assert.equal(await cards.count(), 0)
  assert.equal(reads, 1)
  await go('/host-resources?hostId=unknown-host')
  await text('主机列表中未找到该主机').waitFor()
  assert.equal(await rows.count(), 8)
  assert.equal(await page.locator('.host-row[aria-pressed="true"]').count(), 0)
  assert.equal(reads, 1)
  await go('/monitor')
  await page.locator('.service-card').last().waitFor()
  assert.equal(await stateButton('all').getAttribute('aria-pressed'), 'true')
  pass('an instance link selects the right-hand host detail, with clear empty states for unmapped and unknown hosts')

  state = 'failure'
  await button('监控').click()
  await page.getByRole('menuitem', { name: '主机资源', exact: true }).click()
  const initialRetry = page.locator('.monitor-summary .monitor-retry')
  await initialRetry.waitFor()
  assert.equal(await appRow.locator('.host-status').innerText(), '读取失败')
  assert.equal(await page.locator('.summary-note').innerText(), '1 台读取失败')
  assert.equal(await detail.locator('.monitor-retry').count(), 0)
  assert.equal(await initialRetry.locator('svg:visible').count(), 1)
  assert.deepEqual(await initialRetry.evaluate(node => {
    const style = getComputedStyle(node)
    return [style.backgroundColor, style.borderTopWidth, style.borderRadius, style.height]
  }), ['rgb(255, 255, 255)', '1px', '6px', '32px'])
  assert.deepEqual(await page.locator('.host-group').evaluateAll(groups => groups.map(group => group.getAttribute('aria-label'))),
    ['应用服务器', '算法虚拟机', '数据存储虚拟机'])
  assert.equal(await page.locator('.host-roster h2').count(), 0)
  assert.deepEqual(await rows.locator('.host-name').allTextContents(), [
    host.name, '应用服务器 02', '算法服务 VM1', '算法服务 VM2', 'PostgreSQL VM1', 'PostgreSQL VM2', 'PostgreSQL VM3', 'MinIO VM',
  ])
  assert.equal(await app.getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByRole('heading', { name: '主机资源', exact: true }).count(), 0)
  assert.equal(await button('重试').count(), 1)

  state = 'empty'
  const originalRetryBounds = await initialRetry.boundingBox()
  deferredRetry = Promise.withResolvers()
  const recovering = retry()
  await button('重试中…').waitFor()
  assert.equal(await initialRetry.isDisabled(), true)
  assert.deepEqual(await initialRetry.boundingBox(), originalRetryBounds)
  deferredRetry.resolve()
  await recovering
  deferredRetry = undefined
  await text('暂无采样数据').waitFor()
  assert.equal(await button('重试').count(), 0)
  assert.equal(await page.locator('.summary-note').count(), 0)
  assert.equal(await latest.count(), 0)
  assert.equal(await cards.count(), 4)
  state = 'ready'
  await poll()
  assert.deepEqual(await values(), ['0%', '37.69%', '83.88%', '1.00 MiB/s', '1.40 KiB/s'])
  await waitForLatest(history.at(-1).collectedAt)
  assert.equal(await latest.innerText(), '采集于 2026-11-18 16:59:41')
  assert.deepEqual(await cards.locator('h2').allTextContents(), ['CPU', '内存', '磁盘', '网络'])
  await toggle('app-2').press('Enter')
  assert.equal(await toggle('app-2').getAttribute('aria-pressed'), 'true')
  assert.equal(await cards.count(), 0)
  await app.press('Space')
  assert.equal(await app.getAttribute('aria-pressed'), 'true')
  assert.equal(await cards.count(), 4)
  pass('the roster uses three groups, defaults to the first connected host, and puts a single retry above the content on page failure')

  const cpu = card('CPU'), disk = card('磁盘'), network = card('网络')
  const xAxis = await cpu.locator('text.axis').allTextContents()
  for (const chart of await cards.all()) assert.deepEqual(await chart.locator('text.axis').allTextContents(), xAxis)
  for (const [key, color, opacity, count] of [
    ['cpuPercent', '#275bd7', '0.4', 2], ['memoryPercent', '#087e75', '0.4', 2],
    ['diskReadBps', '#275bd7', '0.3', 2], ['diskWriteBps', '#bf5b0a', '0.3', 2],
    ['netRxBps', '#087e75', '0.2', 2], ['netTxBps', '#bb3674', '0.2', 1],
  ]) {
    const line = page.locator(`[data-series="${key}"]`)
    const area = page.locator(`[data-series-area="${key}"]`)
    assert.equal(await line.getAttribute('stroke'), color)
    assert.equal(await area.getAttribute('fill'), color)
    assert.equal(await area.getAttribute('fill-opacity'), opacity)
    const strokes = await paths(line)
    const fills = await area.locator('.metric-area').evaluateAll(nodes => nodes.map(node => node.getAttribute('d')))
    assert.equal(strokes.length, count)
    assert.equal(fills.length, count)
    const baseline = await line.locator('xpath=..').locator('g.axis line').first().getAttribute('y1')
    for (let index = 0; index < count; index++) {
      assert.match(strokes[index], /^M .* C /)
      assert.ok(fills[index].startsWith(strokes[index]))
      assert.equal(fills[index].match(/ L \S+ (\S+) H \S+ Z$/)?.[1], baseline)
    }
  }
  assert.equal(await cpu.locator('.metric-current strong').innerText(), '0%')
  assert.deepEqual(await network.locator('.metric-current strong').allTextContents(), ['1.00 MiB/s', '1.40 KiB/s'])
  assert.ok((await network.locator('g.axis text').allTextContents()).every(label => label.endsWith(' MiB/s')))
  const trend = network.locator('.metric-trend')
  await trend.focus()
  assert.deepEqual(await tips(network), ['1.00 MiB/s', '1.40 KiB/s'])
  const dot = await network.locator('[data-series="netRxBps"] circle').last().boundingBox()
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2)
  assert.deepEqual(await tips(network), ['1.00 MiB/s', '1.40 KiB/s'])
  await trend.press('ArrowLeft')
  await trend.press('ArrowLeft')
  assert.deepEqual(await tips(network), ['1.00 MiB/s', '<0.01 B/s'])
  await trend.press('ArrowLeft')
  assert.deepEqual(await tips(network), ['1.00 MiB/s', '—'])
  await trend.press('ArrowLeft')
  assert.deepEqual(await tips(network), ['1.00 MiB/s', '0 B/s'])
  await trend.blur()
  pass('smooth strokes and same-colored independent fills share a zero baseline and break at gaps; low rates retain usable units in current values and tooltips')

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  try {
    phone.on('pageerror', error => errors.push(error.message))
    phone.on('request', trackRequest)
    await phone.route(base + path, supplyHistory)
    await phone.goto(`${base}/host-resources?hostId=app-1`)
    await phone.getByLabel('用户名', { exact: true }).fill('admin')
    await phone.getByLabel('密码', { exact: true }).fill('admin123')
    await phone.getByRole('button', { name: '登录', exact: true }).click()
    await phone.locator('.metric-card').last().waitFor()
    const phoneHost = phone.locator('[data-host-id="app-2"] .host-toggle')
    const originalBounds = await phoneHost.boundingBox()
    await phone.locator('.summary-button[data-status="unmapped"]').tap()
    assert.equal(await phoneHost.evaluate(node => node.classList.contains('is-highlighted')), true)
    assert.deepEqual(await phoneHost.boundingBox(), originalBounds)
    assert.equal(await phone.locator('[data-host-id="app-1"] .host-toggle').getAttribute('aria-pressed'), 'true')
    await phone.locator('.summary-button[data-status="all"]').tap()
    assert.equal(await phone.locator('.host-row.is-highlighted, .host-row.is-dimmed').count(), 0)
    const currentReads = reads
    const cdp = await phone.context().newCDPSession(phone)
    for (const [title, expected] of [
      ['CPU', [['2%', '1%', '—', '0%'], ['4%', '2%', '1%', '0.05%']]],
      ['内存', [['37.69%', '14.25 GiB', '0 / 8 GiB'], ['37.69%', '15.53 GiB', '6.19 / 8 GiB']]],
      ['磁盘', [['0 B/s', '202.14 KiB/s'], ['0 B/s', '202.14 KiB/s']]],
      ['网络', [['1.00 MiB/s', '—'], ['1.00 MiB/s', '1.40 KiB/s']]],
    ]) {
      const selected = phone.getByRole('article', { name: title, exact: true })
      const svg = selected.locator('svg')
      const tooltip = selected.locator('.metric-tooltip')
      const cursor = selected.locator('.metric-cursor')
      let previousX = null
      for (const [index, values] of [[1, expected[0]], [3, expected[1]]]) {
        const { collectedAt } = history[index]
        const fraction = (Date.parse(collectedAt) - windowEnd.getTime() + 3600000) / 3600000
        await svg.scrollIntoViewIfNeeded()
        const point = await svg.evaluate((node, fraction) => {
          const axis = node.querySelector('g.axis line')
          const bounds = node.getBoundingClientRect()
          const x = axis.x1.baseVal.value + fraction * (axis.x2.baseVal.value - axis.x1.baseVal.value)
          return { x: bounds.left + x * bounds.width / node.viewBox.baseVal.width, y: bounds.top + 70 }
        }, fraction)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
        await tooltip.waitFor()
        assert.equal(await tooltip.locator('time').getAttribute('datetime'), collectedAt)
        assert.deepEqual(await tips(selected), values)
        const x = await cursor.getAttribute('x1')
        assert.notEqual(x, previousX)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        assert.equal(await cursor.getAttribute('x1'), x)
        assert.equal(await tooltip.locator('time').getAttribute('datetime'), collectedAt)
        assert.deepEqual(await tips(selected), values)
        previousX = x
      }
      await selected.getByRole('heading', { name: title, exact: true }).tap()
      assert.equal(await selected.locator('.metric-cursor, .metric-tooltip').count(), 0)
    }
    assert.equal(reads, currentReads)
  } finally {
    await phone.close()
  }
  pass('390px touch selects and releases two points in every chart, preserves missing CPU and zero Swap values, clears outside and makes no extra request')

  const capacity = await disk.locator('.metric-current strong').innerText()
  assert.equal(await button('吞吐量').getAttribute('aria-pressed'), 'true')
  await button('延迟').click()
  assert.equal(await disk.locator('.legend-unit').innerText(), 'ms')
  assert.equal(await disk.locator('.metric-current strong').innerText(), capacity)
  assert.deepEqual(await disk.locator('text.axis').allTextContents(), xAxis)
  assert.equal(await disk.locator('[data-series="diskReadLatencyMs"] .metric-line').count(), 1)
  assert.equal(await disk.locator('[data-series="diskWriteLatencyMs"] .metric-line').count(), 2)
  const diskTrend = disk.locator('.metric-trend')
  await diskTrend.focus()
  assert.deepEqual(await tips(disk), ['0 ms', '1.09 ms'])
  for (let index = 0; index < 3; index++) await diskTrend.press('ArrowLeft')
  assert.deepEqual(await tips(disk), ['—', '1.09 ms'])
  await diskTrend.blur()
  const initialHistory = history
  history = history.map(point => ({ ...point, diskPercent: null, diskReadLatencyMs: null, diskWriteLatencyMs: null }))
  await poll()
  await text('暂无延迟数据').waitFor()
  assert.equal((await values())[2], '—')
  await button('吞吐量').click()
  assert.equal(await disk.locator('.metric-line').count(), 4)
  await button('延迟').click()
  history = initialHistory
  await poll()
  assert.equal(await button('延迟').getAttribute('aria-pressed'), 'true')
  pass('disk modes retain the capacity, use ms in axes and legend, and handle zero, one missing line, or an empty latency window')

  const previousTime = await latest.getAttribute('datetime')
  windowEnd = new Date(Date.parse(previousTime) + 60000)
  await poll()
  assert.equal(await hostState.count(), 0)
  const previousPaths = await paths(disk)
  windowEnd = new Date(Date.parse(previousTime) + 120000)
  await poll()
  assert.match(await hostState.innerText(), /数据暂未更新 · 最后采集 2026-11-18 16:59:41/)
  assert.equal(await latest.getAttribute('datetime'), previousTime)
  assert.deepEqual(await paths(disk), previousPaths)
  assert.equal(await button('重试').count(), 0)

  const recoveredSample = { ...sample(59, 8), collectedAt: '2026-11-18T09:00:41.000Z' }
  history = [...history, recoveredSample]
  await poll()
  await waitForLatest(recoveredSample.collectedAt)
  assert.equal(await hostState.count(), 0)

  const savedPaths = await paths(disk)
  const savedValues = await values()
  state = 'failure'
  await poll()
  await button('重试').waitFor()
  assert.equal(await page.locator('.monitor-summary .monitor-retry').count(), 1)
  assert.equal(await detail.locator('.monitor-retry').count(), 0)
  assert.match(await hostState.innerText(), /数据暂未更新 · 最后采集 2026-11-18 17:00:41/)
  assert.equal(await latest.getAttribute('datetime'), recoveredSample.collectedAt)
  assert.deepEqual(await paths(disk), savedPaths)
  state = 'empty'
  windowEnd = new Date(Date.parse(recoveredSample.collectedAt) + 3601000)
  await retry()
  assert.equal(await button('重试').count(), 0)
  assert.deepEqual(await values(), savedValues)
  assert.match(await hostState.innerText(), /数据暂未更新 · 最后采集 2026-11-18 17:00:41/)
  assert.equal(await latest.getAttribute('datetime'), recoveredSample.collectedAt)
  assert.deepEqual(await paths(disk), savedPaths)
  assert.equal(await app.getAttribute('aria-pressed'), 'true')
  assert.equal(await button('延迟').getAttribute('aria-pressed'), 'true')
  assert.equal(await appRow.getByText('未接入', { exact: true }).count(), 0)

  state = 'ready'
  await poll()
  assert.deepEqual(await paths(disk), savedPaths)
  assert.match(await hostState.innerText(), /数据暂未更新 · 最后采集 2026-11-18 17:00:41/)

  await toggle('app-2').click()
  const newSample = { ...sample(59, 12, { diskPercent: 0 }), collectedAt: '2026-11-18T10:00:41.000Z' }
  history = [newSample]
  await poll()
  assert.equal(await app.getAttribute('aria-pressed'), 'false')
  await app.click()
  assert.equal((await values())[2], '0%')
  assert.equal(await hostState.count(), 0)
  await waitForLatest(newSample.collectedAt)
  assert.equal(await button('延迟').getAttribute('aria-pressed'), 'true')
  pass('two missed cycles, failed reads, empty windows and stale samples keep time, metrics and curves; retry clears on success and a new sample restores existing UI selections')

  secondHostState = 'offline'
  await poll()
  assert.deepEqual(await counts(), ['8', '1', '1', '6'])
  assert.equal(await stateButton('abnormal').locator('span').innerText(), '离线')
  assert.equal(await row('app-2').locator('.host-status').innerText(), '离线')
  const beforeHighlight = await desktopGeometry()
  await stateButton('abnormal').hover()
  assert.equal(await toggle('app-2').evaluate(node => node.classList.contains('is-highlighted')), true)
  assert.equal(await app.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await counts(), ['8', '1', '1', '6'])
  assert.deepEqual(await desktopGeometry(), beforeHighlight)
  await header.locator('h2').hover()
  assert.equal(await page.locator('.host-row.is-highlighted, .host-row.is-dimmed').count(), 0)
  await toggle('app-2').click()
  assert.equal(await button('重试').count(), 0)
  secondHostState = 'unknown'
  await poll()
  assert.equal(await row('app-2').locator('.host-status').innerText(), '未知')
  assert.equal(await page.locator('.summary-note').count(), 0)
  secondHostState = 'failed'
  await poll()
  assert.deepEqual(await counts(), ['8', '1', '0', '6'])
  assert.equal(await row('app-2').locator('.host-status').innerText(), '读取失败')
  const badge = page.locator('.summary-states .summary-note')
  assert.equal(await badge.innerText(), '1 台读取失败')
  assert.equal(await badge.locator('svg').isVisible(), true)
  const badgeStyle = await badge.evaluate(node => [getComputedStyle(node).color, getComputedStyle(node).backgroundColor])
  assert.deepEqual(badgeStyle, ['rgb(139, 84, 21)', 'rgb(253, 246, 236)'])
  assert.equal(badgeStyle[0], await row('app-2').locator('.host-status').evaluate(node => getComputedStyle(node).color))
  const unmappedBounds = await stateButton('unmapped').boundingBox()
  const badgeBounds = await badge.boundingBox()
  const badgeGap = badgeBounds.x - unmappedBounds.x - unmappedBounds.width
  assert.ok(badgeGap > 0 && badgeGap <= 12)
  assert.ok(Math.abs(badgeBounds.y + badgeBounds.height / 2 - unmappedBounds.y - unmappedBounds.height / 2) < 1)
  await button('收起主机列表').click()
  assert.deepEqual(await badge.boundingBox(), badgeBounds)
  const viewport = page.viewportSize()
  await page.setViewportSize({ width: 390, height: 844 })
  await paint()
  const narrowSummary = await page.locator('.status-overview').boundingBox()
  assert.ok((await badge.boundingBox()).y >= narrowSummary.y + narrowSummary.height)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  await page.setViewportSize(viewport)
  await button('展开主机列表').click()
  await header.getByRole('button', { name: '重试', exact: true }).waitFor()
  assert.equal(await button('重试').count(), 1)
  assert.equal(await page.locator('.monitor-summary .monitor-retry, .host-roster .monitor-retry').count(), 0)
  state = 'failure'
  await poll()
  assert.equal(await page.locator('.summary-note').innerText(), '2 台读取失败')
  assert.equal(await page.locator('.monitor-summary .monitor-retry').count(), 1)
  assert.equal(await detail.locator('.monitor-retry').count(), 0)
  state = 'ready'
  secondHostState = 'online'
  await retry()
  assert.equal(await toggle('app-2').getAttribute('aria-pressed'), 'true')
  assert.equal(await row('app-2').locator('.host-status').innerText(), '在线')
  assert.deepEqual(await counts(), ['8', '2', '0', '6'])
  assert.equal(await page.locator('.summary-note').count(), 0)
  secondHostState = null
  await poll()
  pass('offline, unknown and read failures stay distinct, one or two failed reads produce the correct count, and recovery clears it')

  await go('/monitor')
  await page.locator('.service-card').last().waitFor()
  const stoppedAt = reads
  await page.clock.fastForward(120000)
  assert.equal(reads, stoppedAt)
  await go('/host-resources?hostId=app-1')
  await waitForLatest(newSample.collectedAt)
  assert.equal(await app.getAttribute('aria-pressed'), 'true')
  assert.equal(reads, stoppedAt + 1)
  await poll()
  assert.equal(reads, stoppedAt + 2)
  for (const width of [624, 320]) {
    await page.setViewportSize({ width, height: 850 })
    await paint()
    const positions = await cards.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
    assert.equal(positions.length, 4)
    assert.ok(positions.every((point, index) => index === 0 || point.top >= positions[index - 1].bottom))
    const pageWidth = await page.evaluate(() => ({ client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }))
    assert.ok(pageWidth.scroll <= pageWidth.client + 1, width + 'px overflow: ' + JSON.stringify(pageWidth))
  }
  await go('/host-resources?hostId=minio-vm')
  await text('该主机尚未接入监控').waitFor()
  assert.equal(await toggle('minio-vm').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(errors, [])
  assert.deepEqual(unexpectedReads, [])
  pass('deep links select mapped and unmapped entries, narrow charts stay readable, and one poll resumes after re-entry')

  for (const [width, height] of [[1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height })
    await go('/monitor')
    const servicePanel = page.locator('.service-groups')
    await servicePanel.locator('.service-card').last().waitFor()
    await page.evaluate(() => window.scrollTo(0, 0))
    await paint()
    const serviceBox = await servicePanel.boundingBox()
    assert.equal(await page.locator('.summary-feedback').count(), 0)
    await go('/host-resources')
    await detail.locator('[data-metric="cpuPercent"]').getByText('12%', { exact: true }).waitFor()
    await page.evaluate(() => window.scrollTo(0, 0))
    await paint()
    const shown = await desktopGeometry()
    assert.equal(shown.bottomSpace, 48)
    assert.ok(shown.gutter > 0)
    const directoryBounds = await page.locator('.host-directory').boundingBox()
    const detailBounds = await detail.boundingBox()
    const headerBounds = await header.boundingBox()
    assert.equal(directoryBounds.x, serviceBox.x)
    assert.equal(headerBounds.y, serviceBox.y)
    assert.ok(directoryBounds.y > headerBounds.y + headerBounds.height)
    assert.equal(directoryBounds.y, detailBounds.y)
    assert.equal(directoryBounds.height, detailBounds.height)
    assert.equal(await page.locator('.summary-feedback').count(), 0)
    assert.equal(await rows.count(), 8)
    await toggle('app-2').click()
    await text('该主机尚未接入监控').waitFor()
    await paint()
    assert.deepEqual(await desktopGeometry(), shown)
    await app.click()
    await cards.last().waitFor()
    assert.deepEqual(await desktopGeometry(), shown)
    const chartBoxes = await cards.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
    assert.equal(chartBoxes[0].top, chartBoxes[1].top)
    assert.equal(chartBoxes[2].top, chartBoxes[3].top)
    measurements.push({ viewport: [width, height], shown })
  }
  pass('1440×900 and 1920×1080 keep the roster and detail fixed with reserved scrollbar space while switching hosts')

  extraHosts = Array.from({ length: 24 }, (_, index) => ({
    hostId: 'extra-' + index, displayName: { 'zh-CN': '测试节点 ' + index }, mapped: false, group: 'storage',
  }))
  await poll()
  assert.equal(await rows.count(), 32)
  const longRoster = await page.locator('.host-roster').evaluate(scroller => {
    const before = window.scrollY
    scroller.scrollTop = scroller.scrollHeight
    const end = scroller.querySelector('[data-host-id="extra-23"]')?.getBoundingClientRect()
    return scroller.scrollTop > 0 && end.bottom <= scroller.getBoundingClientRect().bottom && window.scrollY === before
  })
  assert.ok(longRoster)
  await button('收起主机列表').click()
  await button('展开主机列表').click()
  assert.equal(await app.getAttribute('aria-pressed'), 'true')
  extraHosts = []
  await poll()
  pass('a long directory scrolls inside the sidebar and reopens with the same host selected')

  await page.setViewportSize({ width: 390, height: 844 })
  const menu = name => page.getByRole('menuitem', { name, exact: true })
  const captureNav = async name => {
    await page.evaluate(() => window.scrollTo(0, 0))
    await paint()
    const geometry = await page.evaluate(() => {
      const header = document.querySelector('.header')
      const navigation = document.querySelector('.primary-navigation')
      const y = node => node.getBoundingClientRect().y - header.getBoundingClientRect().y
      return {
        height: header.getBoundingClientRect().height,
        width: navigation.getBoundingClientRect().width,
        rowOffsets: [...navigation.querySelectorAll('.settings-trigger, .el-menu-item')].map(y),
        overflow: navigation.scrollWidth > navigation.clientWidth || document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })
    assert.equal(geometry.overflow, false)
    await shot(`390-${name}`, { clip: { x: 0, y: 0, width: 390, height: 234 } })
    measurements.push({ view: name, viewport: [390, 844], ...geometry })
    return geometry
  }
  await button('监控').click()
  await menu('主机资源').click()
  await app.waitFor()
  await toggle('app-2').click()
  const mobileNav = await captureNav('hosts-unmapped')
  await app.click()
  await cards.last().waitFor()
  assert.deepEqual(await captureNav('hosts-selected'), mobileNav)
  const mobileCollapse = button('收起主机列表')
  const mobileCollapseBounds = await mobileCollapse.boundingBox()
  await mobileCollapse.click()
  await page.locator('.host-directory').waitFor({ state: 'hidden' })
  await app.waitFor({ state: 'hidden' })
  const mobileExpand = button('展开主机列表')
  assert.equal(await mobileExpand.getAttribute('aria-expanded'), 'false')
  assert.deepEqual(await mobileExpand.boundingBox(), mobileCollapseBounds)
  await mobileExpand.click()
  assert.equal(await app.getAttribute('aria-pressed'), 'true')
  const positions = await cards.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
  assert.ok(positions.every((rect, index) => index === 0 || rect.top >= positions[index - 1].bottom))
  await button('监控').click()
  await menu('服务状态').click()
  await page.locator('.service-card').last().waitFor()
  assert.deepEqual(await captureNav('service-status'), mobileNav)
  for (const [label, name, url] of [['申请人列表', 'applicants', '/applicants'], ['日志查询', 'logs', '/logs'], ['审计查询', 'audits', '/audits']]) {
    await menu(label).click()
    await page.waitForURL(base + url)
    assert.deepEqual(await captureNav(name), mobileNav)
  }
  await button('更多').click()
  await menu('账户管理').click()
  await page.waitForURL('**/accounts')
  await button('更多').click()
  await menu('阈值配置').waitFor()
  assert.equal(await page.locator('.settings-nav-trigger.is-active').count(), 1)
  assert.equal(new Set(mobileNav.rowOffsets).size, 1)
  assert.deepEqual(errors, [])
  assert.deepEqual(unexpectedReads, [])
  pass('390px resources, service status and query pages share one navigation row and height; More retains settings without horizontal overflow')

  await page.setViewportSize({ width: 1440, height: 900 })
  catalogSize = 1
  await go('/host-resources')
  await detail.locator('.host-status[data-status="normal"]').waitFor()
  assert.equal(await rows.count(), 0)
  assert.equal(await page.locator('.monitor-summary, .host-directory').count(), 0)
  assert.equal((await detail.boundingBox()).width, (await page.locator('.host-resources').boundingBox()).width)
  assert.equal(await detail.locator('.host-ip').innerText(), host.ip)
  assert.equal(await cards.count(), 4)
  state = 'failure'
  await poll()
  assert.equal(await detail.locator('.host-status').innerText(), '读取失败')
  assert.equal(await detail.locator('.host-page-feedback .monitor-retry').count(), 1)
  assert.equal(await button('重试').count(), 1)
  assert.equal(await detail.locator('.monitor-detail-header .monitor-retry').count(), 0)
  state = 'ready'
  await retry()
  assert.equal(await button('重试').count(), 0)
  assert.equal(await detail.locator('.host-status').innerText(), '在线')
  pass('a one-host directory uses full-width details, with connection state and a single content-top retry')

  await go('/monitor')
  state = 'directory-failure'
  await go('/host-resources')
  await detail.locator('.host-page-feedback .monitor-retry').waitFor()
  assert.equal(await page.locator('.monitor-summary, .host-directory').count(), 0)
  assert.equal(await button('重试').count(), 1)
  catalogSize = 0
  state = 'ready'
  await retry()
  await text('暂无主机配置').waitFor()
  assert.equal(await button('重试').count(), 0)
  assert.equal(await cards.count(), 0)
  assert.deepEqual(errors, [])
  pass('an unreadable directory retries at the content top and a successful empty directory shows its own empty state')
} catch (error) {
  failure = error.stack
  console.error(error)
  await page.screenshot({ path: `${out}/failure.png`, fullPage: true }).catch(() => {})
  process.exitCode = 1
} finally {
  await fs.writeFile(`${out}/report.json`, JSON.stringify({ checks, measurements, errors, unexpectedReads, failure }, null, 2))
  await browser.close()
}
