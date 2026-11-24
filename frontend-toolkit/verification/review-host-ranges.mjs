import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { HOST_RESOURCES_PATH, HOST_RESOURCE_RANGES } from '../../src/constants/hostResources.js'
import { sampleHost, stubHealth, testHosts } from './host-overview-fixture.mjs'

const base = new URL(process.env.ABIS_PREVIEW_URL || 'http://127.0.0.1:5186').origin
const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Shanghai', locale: 'zh-CN', reducedMotion: 'reduce' })
const end = new Date('2026-11-19T02:00:00Z')
const errors = [], reads = [], unexpected = []
const host = sampleHost(testHosts[0])
const sample = (offset, cpuPercent) => ({
  collectedAt: new Date(end.getTime() - offset).toISOString(), cpuPercent, cpuUserPercent: cpuPercent / 2,
  cpuSystemPercent: 0.25, cpuIowaitPercent: 0, memoryPercent: 40, memoryUsedGiB: 12, memoryTotalGiB: 32,
  memoryCacheGiB: 16, swapUsedGiB: 0, swapTotalGiB: 8, diskPercent: 55,
  diskUsedGiB: 100, diskTotalGiB: 200, diskReadBps: 0, diskWriteBps: 250000,
  diskReadLatencyMs: 0, diskWriteLatencyMs: 1, netRxBps: 1055200, netTxBps: 1433,
})
const minute = sample(25_000, 42.25)
const endpoint = `${base}${HOST_RESOURCES_PATH}`
const rangeOf = value => new URL(value).searchParams.get('range') ?? '1h'
let emptyRange = '24h', failedRange, mapped = host, hold30d
let gotDelayed
const button = name => page.getByRole('button', { name, exact: true })
const rangeSelect = page.getByRole('combobox', { name: '历史范围', exact: true })
const cards = page.locator('.metric-card')
const cpu = cards.first()
const hostToggle = id => page.locator('[data-host-id="' + id + '"] .host-toggle')
const detail = page.locator('#host-detail')
const header = page.locator('.host-layout-header')
const overviewCpu = detail.locator('[data-metric="cpuPercent"] .host-metric-value')
const currentCpu = cpu.locator('.metric-current strong')
const status = header.locator('.monitor-feedback.is-error')
const counts = () => page.locator('.status-overview .summary-count').allTextContents()
const pass = name => console.log('PASS', name)
const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
const waitForRead = range => page.waitForResponse(response => response.url().startsWith(endpoint) && rangeOf(response.url()) === range)
const after = async (range, trigger) => { const pending = waitForRead(range); await trigger(); await pending; await paint() }
const choose = range => after(range, () => rangeSelect.selectOption(range))
const chartPaths = () => cpu.locator('.metric-line').evaluateAll(nodes => nodes.map(node => node.getAttribute('d')))
const go = path => page.evaluate(path => document.querySelector('#app').__vue_app__.config.globalProperties.$router.push(path), path)

const healthEndpoint = await stubHealth(page, base)
page.on('pageerror', error => errors.push(error.message))
page.on('request', request => {
  if (['fetch', 'xhr'].includes(request.resourceType()) && !request.url().startsWith(endpoint)
    && request.url() !== base + '/config/console-display.json'
    && !request.url().startsWith(healthEndpoint)) unexpected.push(request.url())
})
await page.route(url => url.origin === base && url.pathname === HOST_RESOURCES_PATH, async route => {
  const range = rangeOf(route.request().url())
  reads.push(range)
  const interval = HOST_RESOURCE_RANGES[range].intervalMs
  const history = range === emptyRange || range === failedRange ? [] : [sample(interval * 4, 8), sample(interval * 3, 12), sample(interval, 0)]
  let latest = minute
  if (range === '30d' && hold30d) {
    latest = sample(10_000, 99)
    gotDelayed()
    await hold30d
  }
  await route.fulfill({
    json: {
      hosts: testHosts.map(host => ({ ...host, mapped: host.hostId === mapped.id })),
      items: [{ ...mapped, connectionStatus: 'online', sample: latest, history, ...(range === failedRange ? { historyError: true } : {}) }],
    },
    headers: { Date: end.toUTCString() },
  })
})

try {
  await page.clock.install()
  await page.goto(`${base}/login`)
  await page.getByLabel('用户名', { exact: true }).fill('admin')
  await page.getByLabel('密码', { exact: true }).fill('admin123')
  await button('登录').click()
  await page.waitForURL('**/monitor')
  await button('监控').click()
  await page.getByRole('menuitem', { name: '主机资源', exact: true }).click()
  await detail.getByText('42.25%', { exact: true }).first().waitFor()
  assert.equal(await hostToggle(host.id).getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await counts(), ['8', '1', '0', '7'])
  assert.equal(await rangeSelect.inputValue(), '1h')
  assert.deepEqual(await rangeSelect.locator('option').allTextContents(), ['近 1 小时', '近 12 小时', '近 24 小时', '近 7 天', '近 30 天'])
  await button('延迟').click()
  await choose('1w')
  const expandedWidth = (await cpu.locator('svg').boundingBox()).width
  const readsBeforeCollapse = reads.length
  const collapse = button('收起主机列表')
  const expand = button('展开主机列表')
  assert.equal(await collapse.getAttribute('title'), '收起主机列表')
  assert.equal(await collapse.locator('svg').count(), 2)
  assert.equal(await collapse.locator('svg.roster-toggle-arrow').count(), 1)
  assert.equal(await collapse.getAttribute('aria-expanded'), 'true')
  const collapseBounds = await collapse.boundingBox()
  await collapse.press('Enter')
  await paint()
  assert.equal(await expand.getAttribute('aria-expanded'), 'false')
  assert.equal(await expand.getAttribute('title'), '展开主机列表')
  assert.equal(await expand.evaluate(node => node === document.activeElement), true)
  assert.equal(await page.locator('.host-directory').isVisible(), false)
  assert.equal(await hostToggle(host.id).isVisible(), false)
  const layoutBounds = await page.locator('.host-layout').boundingBox()
  const detailBounds = await detail.boundingBox()
  assert.equal(detailBounds.x, layoutBounds.x)
  assert.equal(detailBounds.width, layoutBounds.width)
  const expandBounds = await expand.boundingBox()
  const titleBounds = await header.locator('h2').boundingBox()
  assert.deepEqual(expandBounds, collapseBounds)
  assert.ok(expandBounds.x + expandBounds.width < titleBounds.x)
  assert.ok(Math.abs(expandBounds.y + expandBounds.height / 2 - titleBounds.y - titleBounds.height / 2) < 1)
  assert.ok((await cpu.locator('svg').boundingBox()).width > expandedWidth)
  assert.equal(await rangeSelect.inputValue(), '1w')
  assert.equal(await button('延迟').getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Space')
  await paint()
  assert.equal(await collapse.evaluate(node => node === document.activeElement), true)
  assert.equal(await hostToggle(host.id).getAttribute('aria-pressed'), 'true')
  assert.equal(await rangeSelect.inputValue(), '1w')
  assert.equal(reads.length, readsBeforeCollapse)
  assert.equal((await cpu.locator('svg').boundingBox()).width, expandedWidth)
  pass('one fixed button hides and reopens the directory by keyboard while preserving the host, range and disk mode')
  assert.equal(await button('延迟').getAttribute('aria-pressed'), 'true')
  assert.equal(await overviewCpu.innerText(), '42.25%')
  assert.equal(await currentCpu.innerText(), '42.25%')
  assert.equal(await page.locator('.detail-collection time').getAttribute('datetime'), minute.collectedAt)
  assert.equal(await status.count(), 0)
  const axis = await cpu.locator('text.axis tspan').allTextContents()
  assert.deepEqual([axis[0], axis.at(-1)], ['11/12', '11/19'])
  for (const card of await cards.all()) assert.deepEqual(await card.locator('text.axis tspan').allTextContents(), axis)
  const paths = await chartPaths()
  assert.equal(paths.length, 1)
  assert.equal(await cpu.locator('.metric-area').count(), 1)
  assert.equal(await cpu.locator('[data-series="cpuPercent"] circle').count(), 1)
  assert.ok(Number(paths[0].split(' ')[1]) > 300, 'week with sparse history leaves a blank lead-in')
  const trend = cpu.locator('.metric-trend')
  await trend.focus()
  assert.deepEqual(await cpu.locator('.tooltip-reading strong').allTextContents(), ['0%', '0%', '0.25%', '0%'])
  assert.equal(await cpu.locator('.metric-tooltip time').getAttribute('datetime'), sample(7_200_000, 0).collectedAt)
  pass('the five options share one window; a long range retains minute readings, uses its expected gap, and selects its own historical point')

  failedRange = '1w'
  await after('1w', () => page.clock.fastForward(60000))
  assert.match(await status.innerText(), /读取趋势失败/)
  assert.deepEqual(await counts(), ['8', '1', '0', '7'])
  assert.equal(await page.locator('.summary-note').count(), 0)
  assert.equal(await page.locator('.monitor-summary .monitor-retry').count(), 0)
  assert.deepEqual(await chartPaths(), paths)
  assert.equal(await currentCpu.innerText(), '42.25%')
  failedRange = undefined
  await after('1w', () => button('重试').click())
  assert.equal(await status.count(), 0)
  assert.equal(await rangeSelect.inputValue(), '1w')
  assert.equal(await button('延迟').getAttribute('aria-pressed'), 'true')
  await choose('24h')
  assert.equal(await page.locator('.metric-tooltip').count(), 0)
  assert.equal(await page.getByText('该时段暂无数据', { exact: true }).count(), 4)
  assert.equal(await currentCpu.innerText(), '42.25%')
  assert.equal(await overviewCpu.innerText(), '42.25%')
  failedRange = '12h'
  await choose('12h')
  assert.equal(await page.locator('.metric-line').count(), 0)
  assert.equal(await page.getByText('读取趋势失败', { exact: true }).count(), 1)
  assert.equal(await page.getByText('暂无可用趋势', { exact: true }).count(), 4)
  assert.equal(await currentCpu.innerText(), '42.25%')
  failedRange = undefined
  await after('12h', () => header.getByRole('button', { name: '重试', exact: true }).click())
  assert.equal(await hostToggle(host.id).getAttribute('aria-pressed'), 'true')
  assert.equal(await status.count(), 0)
  assert.equal(await rangeSelect.inputValue(), '12h')
  assert.equal(await button('延迟').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await cpu.locator('text.axis').first().locator('tspan').allTextContents(), ['22:00', '11/18'])
  pass('polling and retry retain range and disk mode; empty and failed windows preserve minute values without borrowing another range')

  // Let a superseded response complete even after the view cancels its request.
  await page.evaluate(async () => {
    const api = (await import('/src/api/index.js')).default
    const read = api.getHostResources
    api.getHostResources = args => args?.range === '30d' ? read({ range: '30d' }) : read(args)
  })
  let release30d
  hold30d = new Promise(resolve => { release30d = resolve })
  const received30d = new Promise(resolve => { gotDelayed = resolve })
  const response30d = waitForRead('30d')
  await rangeSelect.selectOption('30d')
  await received30d
  await choose('1h')
  const minutePaths = await chartPaths()
  release30d()
  await response30d
  await paint()
  hold30d = undefined
  assert.equal(await rangeSelect.inputValue(), '1h')
  assert.deepEqual(await chartPaths(), minutePaths)
  assert.equal(await currentCpu.innerText(), '42.25%')
  assert.equal(await overviewCpu.innerText(), '42.25%')
  assert.equal(await button('延迟').getAttribute('aria-pressed'), 'true')
  await hostToggle('app-2').click()
  assert.equal(await rangeSelect.count(), 0)
  const readsBefore = reads.length
  await after('1h', () => page.clock.fastForward(60000))
  assert.deepEqual(reads.slice(readsBefore), ['1h'])
  pass('a superseded 30-day response cannot overwrite 1-hour charts or minute values, and polling continues on an unmapped selection')

  mapped = sampleHost(testHosts[1])
  await go('/monitor')
  await page.waitForURL(`${base}/monitor`)
  await go('/host-resources?hostId=app-2')
  await hostToggle(mapped.id).waitFor()
  assert.equal(await hostToggle(mapped.id).getAttribute('aria-pressed'), 'true')
  assert.equal(await hostToggle(host.id).locator('.host-status').innerText(), '未接入')
  assert.deepEqual(errors, [])
  assert.deepEqual(unexpected, [])
  pass('a different returned host mapping controls connection, expansion and deep links without a client-side host binding')
} finally {
  await browser.close()
}
