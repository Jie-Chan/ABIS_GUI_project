// Run against Vite integration mode. Playwright intercepts all management API requests.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import zh from '../../src/locales/zh-CN/logs.json' with { type: 'json' }
import fr from '../../src/locales/fr-FR/logs.json' with { type: 'json' }
import zhCommon from '../../src/locales/zh-CN/common.json' with { type: 'json' }
import frCommon from '../../src/locales/fr-FR/common.json' with { type: 'json' }

const base = new URL(process.env.ABIS_PREVIEW_URL || 'http://127.0.0.1:5187').origin
const out = process.env.ABIS_QA_OUTPUT_DIR || fileURLToPath(new URL('./qa-output/sync-request-drawer/', import.meta.url))
const day = '2026-11-27'
const receivedAt = `${day}T14:34:24.097321`
const responseSentAt = `${day}T14:34:24.671903`
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNYfeABAARlAkw7Ji7dAAAAAElFTkSuQmCC'
const longReason = 'The fingerprint service interrupted enrollment after loading the capture. The service could not open the capture descriptor and discarded the incomplete biometric record before sending its result. The registration can only continue after a new capture is received.'
const failureLabels = {
  'zh-CN': '指纹服务读取样本后中止注册。服务无法读取本次采集的描述信息，已清理本次调用建立的临时记录。请检查采集参数、样本完整性以及各指位的图像状态，确认与实际采集信息相符后，重新提交本次注册请求。',
  'fr-FR': 'Le service d’empreintes a interrompu l’enrôlement après avoir chargé la capture. Il n’a pas pu ouvrir le descripteur de la capture et a supprimé l’enregistrement biométrique incomplet avant d’envoyer sa réponse. Une nouvelle capture doit être reçue, validée et rattachée au bon demandeur avant de relancer l’enrôlement.',
}

function record(requestId, { api = 'enrollment', modality = 'fingerprint', result = 'success', steps = [], responseBody }) {
  const method = api === 'enrollment' ? 'PUT' : 'POST'
  const path = api === 'enrollment' ? `/abis/${modality}` : `/abis/${modality}/identification`
  const envelope = (time, level, content) => `[${day} 14:34:24.${time}][abis_log][${level}][app] ${content}`
  const http = (kind, time, verb, url, status) => envelope(time, 'INFO',
    `HTTP_${kind}: requestId=${requestId}, method=${verb}, path=${url}${status === undefined ? '' : `, status=${status}`}`)
  const debug = (time, content) => envelope(time, 'DEBUG', `requestId=${requestId}, ${content}`)
  return {
    requestId, api, modality, result, receivedAt, responseSentAt, costMs: 574,
    userId: '000042', sourceIp: '192.0.2.9',
    requestBody: { userId: '000042', params: [{ bioId: 'qa-probe' }] },
    responseBody: responseBody ?? { code: 200, message: 'Processing successful' },
    lokiLogs: [
      http('REQUEST', '097321', method, path),
      ...steps.map(([time, content]) => debug(time, content)),
      http('RESPONSE', '671903', method, path, 200),
    ],
  }
}

const success = record('qa-enrollment-success', {
  steps: [['149689', 'received fingerprint add request'], ['443087', 'operation=enroll, enrollment successful']],
})
const identification = record('qa-identification', {
  api: 'identification', modality: 'face',
  steps: [['340678', 'received face identification request'], ['619819', 'message: Processing successful']],
  responseBody: { code: 200, results: [{ bioId: 'qa-probe', target: [{ userId: '000043', score: 95 }] }] },
})
identification.lokiLogs.push(
  `[${day} 14:34:24.119823][abis_log][INFO][app] HTTP_REQUEST: requestId=${identification.requestId}, method=POST, path=/abis/face/features`,
  `[${day} 14:34:24.280167][abis_log][INFO][app] HTTP_RESPONSE: requestId=${identification.requestId}, method=POST, path=/abis/face/features, status=200`,
)
const failed = record('qa-enrollment-failure', {
  result: 'failure', responseBody: { code: 611, message: longReason },
  steps: [['149689', 'received fingerprint add request']],
})
const untimed = record('qa-enrollment-missing-times', { result: 'failure', responseBody: { code: 611 } })
const fixtures = [success, identification, failed, untimed]
const comparison = {
  ...identification,
  requestBody: { params: [{ bioId: 'qa-probe', userId: '000042', bioImage: pixel }] },
  responseBody: { code: 200, results: [{ bioId: 'qa-probe', target: [{ userId: '000043', score: 95, url: pixel }] }] },
}

async function assertLayout(drawer) {
  const layout = await drawer.evaluate(node => {
    const title = getComputedStyle(node.querySelector('.el-drawer__title'))
    const header = getComputedStyle(node.querySelector('.el-drawer__header'))
    const summary = node.querySelector('.request-summary')
    const region = node.querySelector('.request-detail-region')
    const stage = node.querySelector('.request-stage')
    const stageHeader = getComputedStyle(stage.querySelector('.stage-toggle'))
    const clock = node.querySelector('.sync-log-time')
    const timeline = node.querySelector('.sync-log-node')
    const clockRange = document.createRange()
    clockRange.selectNodeContents(clock)
    const rail = getComputedStyle(timeline, '::before')
    const marker = timeline.querySelector('.sync-log-marker').getBoundingClientRect()
    return {
      title: [title.fontSize, title.fontWeight, header.borderBottomWidth],
      summaryRows: [...summary.rows].map(row => [...row.cells].map(cell => cell.colSpan)),
      regionGap: region.getBoundingClientRect().top - summary.getBoundingClientRect().bottom,
      border: [getComputedStyle(region).borderTopWidth, getComputedStyle(stage).borderTopWidth, stageHeader.borderBottomWidth],
      columns: [clock.clientWidth, getComputedStyle(timeline).gridTemplateColumns.split(' ')[1], getComputedStyle(timeline).columnGap],
      clockStyle: [getComputedStyle(clock).fontSize, getComputedStyle(clock).textAlign],
      clockFits: clockRange.getBoundingClientRect().width <= clock.clientWidth,
      markerAligned: Math.abs(timeline.getBoundingClientRect().left + parseFloat(rail.left) + 0.5 - marker.left - marker.width / 2) < 1,
      overflow: [...node.querySelectorAll('.el-drawer__body, .request-detail-region, .el-tabs__content, .sync-log-node')]
        .filter(block => block.scrollWidth > block.clientWidth + 1).map(block => block.className),
    }
  })
  assert.deepEqual(layout.title, ['18px', '600', '1px'])
  assert.deepEqual(layout.summaryRows, [[1, 3], [1, 3], [1, 3], [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1], [1, 3]])
  assert.ok(Math.abs(layout.regionGap - 12) < 1)
  assert.deepEqual(layout.border, ['1px', '0px', '1px'])
  assert.deepEqual(layout.columns, [91, '14px', '8px'])
  assert.deepEqual(layout.clockStyle, ['12px', 'end'])
  assert.ok(layout.clockFits && layout.markerAligned, JSON.stringify(layout))
  assert.deepEqual(layout.overflow, [])
}

await mkdir(out, { recursive: true })
const browser = await chromium.launch()
try {
  for (const [width, height, language, text, common] of [
    [1440, 900, 'zh-CN', zh, zhCommon],
    [1024, 768, 'zh-CN', zh, zhCommon],
    [1024, 768, 'fr-FR', fr, frCommon],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, locale: language, timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce' })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(language => {
      localStorage.setItem('abis_console_http_token', 'qa-drawer-session')
      localStorage.setItem('abis_console_locale', language)
    }, language)
    await page.route('**/config/request-log-messages.json', route => route.fulfill({ json: {
      business: [{ code: 611, message: longReason, labels: failureLabels }],
    } }))
    await page.route('**/abis-admin/**', route => {
      const { pathname } = new URL(route.request().url())
      const fixture = fixtures.find(item => pathname === `/abis-admin/logs/${item.requestId}`)
      function ok(data) { return route.fulfill({ json: { code: 0, data, msg: 'success' } }) }
      if (fixture) return ok(fixture)
      if (pathname === '/abis-admin/logs') return ok({ items: fixtures, total: fixtures.length, serverTime: `${day}T14:35:00+08:00` })
      if (pathname === `/abis-admin/logs/${identification.requestId}/comparison-images`) return ok(comparison)
      if (pathname === '/abis-admin/auth/session') return ok({ account: { id: 'qa', username: 'drawer-qa', role: 'admin', enabled: true } })
      errors.push(`Unmapped management endpoint: ${pathname}`)
      return route.abort()
    })
    await page.goto(`${base}/logs`)
    await page.locator('.request-table tbody tr').first().waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), language)
    const drawer = page.getByRole('dialog', { name: text.detail.title, exact: true })
    for (const fixture of fixtures) {
      const caseName = `${width}x${height}-${language}-${fixture.requestId}`
      const row = page.locator('.request-table tbody tr').filter({ hasText: fixture.requestId })
      await row.getByRole('button', { name: common.detail, exact: true }).click()
      await drawer.locator('.sync-log-node').last().waitFor()
      assert.equal(await drawer.locator('.el-drawer__footer').count(), 0)
      await assertLayout(drawer)
      const stage = drawer.locator('[data-stage="ABIS_HANDLING"]')
      const toggle = stage.locator('.stage-toggle')
      const tabs = drawer.getByRole('tab')
      const expectedTabs = [text.detail.process, text.detail.messages]
      if (fixture === identification) expectedTabs.push(text.detail.images)
      assert.deepEqual(await tabs.allTextContents(), expectedTabs)
      assert.equal(await tabs.first().getAttribute('aria-selected'), 'true')
      const requestTotal = await drawer.getByTestId('request-duration').innerText()
      assert.equal(requestTotal, '574 ms')
      assert.equal(await stage.locator('.stage-duration-label').innerText(), text.duration.exportTotal)
      assert.equal(await stage.locator('.stage-duration-value').innerText(), requestTotal)
      const nodes = drawer.locator('.sync-log-node')
      const expectedStart = fixture === identification ? '14:34:24.119' : fixture === untimed ? '—' : '14:34:24.149'
      assert.deepEqual(await nodes.locator(':scope > time').allTextContents(), ['14:34:24.097', expectedStart, '14:34:24.671'])
      assert.deepEqual(await nodes.locator('h4').allTextContents(), [text.events.received, text.events.processing, text.events.responded])
      assert.equal(await nodes.locator('.sync-log-label').first().evaluate(node => getComputedStyle(node).fontSize), '14px')
      assert.equal(await nodes.nth(0).locator('.el-tag--primary').innerText(), text.syncTimeline.receivedStatus)
      assert.equal(await nodes.nth(2).locator('.el-tag--primary').innerText(), text.syncTimeline.respondedStatus)
      const httpStatus = nodes.nth(2).locator('.sync-log-http-status')
      assert.match(await httpStatus.innerText(), /200/)
      const processing = nodes.nth(1)

      if (fixture.result === 'success') {
        const summary = drawer.locator('.sync-log-progress')
        const colors = await summary.evaluate(node => {
          const style = getComputedStyle(node)
          return [style.backgroundColor, style.color, style.borderInlineStartColor]
        })
        assert.deepEqual(colors, ['rgb(237, 249, 242)', 'rgb(11, 116, 78)', 'rgb(11, 116, 78)'])
      }
      if (fixture === success) {
        assert.equal(await processing.locator('.el-tag--success').innerText(), text.results.success)
        assert.ok(await processing.locator('.sync-log-heading .sync-log-metric').isVisible())
        assert.deepEqual(await processing.locator('.sync-log-step-times time').allTextContents(), ['14:34:24.149', '14:34:24.443'])
      }
      if (fixture === identification) {
        assert.deepEqual(await processing.locator('.sync-log-step-heading strong').allTextContents(),
          [text.syncTimeline.featureExtraction, text.syncTimeline.identification])
        assert.deepEqual(await processing.locator('.sync-log-step-times time').allTextContents(),
          ['14:34:24.119', '14:34:24.280', '14:34:24.340', '14:34:24.619'])
        const durationLabel = text.syncTimeline.stepDuration.split('{duration}')[0]
        const durations = await processing.locator('.sync-log-step-heading .sync-log-metric').allTextContents()
        assert.equal(durations.length, 2)
        assert.ok(durations.every(duration => duration.startsWith(durationLabel)))
      }
      if (fixture.result === 'failure') {
        const result = await drawer.getByTestId('business-summary').innerText()
        const summary = drawer.locator('.request-failure-summary')
        const reason = fixture === failed ? failureLabels[language] : null
        if (reason) {
          await summary.filter({ hasText: reason }).waitFor()
          const lines = await summary.evaluate(node => {
            const content = document.createRange()
            content.selectNodeContents(node)
            return content.getClientRects().length
          })
          assert.ok(lines > 1)
          assert.match(await processing.locator('.sync-log-outcome').innerText(), /611/)
          assert.equal(await processing.locator('.sync-log-outcome dd').first().innerText(), reason)
          assert.equal(await processing.locator('.sync-log-gap').innerText(), text.syncTimeline.endMissing)
        } else {
          assert.equal(await processing.locator('.sync-log-gap').innerText(), text.syncTimeline.processingTimesMissing)
        }
        assert.equal(await summary.innerText(), reason ? `${result} · ${reason}` : result)
        assert.equal(await processing.locator('.el-tag--danger').innerText(), text.results.failure)
      }

      await page.mouse.move(2, 2)
      await page.screenshot({ path: join(out, `${caseName}.png`), animations: 'disabled' })
      await httpStatus.scrollIntoViewIfNeeded()
      const statusBottom = await httpStatus.evaluate(node => node.getBoundingClientRect().bottom)
      const scrollBottom = await drawer.locator('.el-tabs__content').evaluate(node => node.getBoundingClientRect().bottom)
      assert.ok(statusBottom <= scrollBottom)
      if (fixture === failed && language === 'fr-FR') {
        await page.screenshot({ path: join(out, `${caseName}-http.png`), animations: 'disabled' })
      }
      await toggle.click()
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
      assert.equal(await nodes.count(), 0)
      await toggle.click()
      await nodes.last().waitFor()
      const overview = await drawer.locator('.request-summary').boundingBox()
      await tabs.nth(1).click()
      const payloads = drawer.locator('.request-response pre')
      assert.deepEqual((await payloads.allTextContents()).map(json => JSON.parse(json)), [fixture.requestBody, fixture.responseBody])
      assert.deepEqual(await drawer.locator('.request-summary').boundingBox(), overview)
      if (fixture === identification) {
        await tabs.nth(2).click()
        const images = drawer.locator('.request-image-comparison img')
        await images.last().waitFor()
        assert.deepEqual(await images.evaluateAll(elements => elements.map(node => node.naturalWidth)), [1, 1])
        assert.deepEqual(await drawer.locator('.request-summary').boundingBox(), overview)
        await drawer.locator('.request-image-comparison .zoom-trigger').first().click()
        const preview = page.locator('.el-dialog.comparison-preview')
        await preview.waitFor()
        await page.keyboard.press('Escape')
        await preview.waitFor({ state: 'hidden' })
        assert.ok(await drawer.isVisible())
      }
      await tabs.first().click()
      await nodes.last().waitFor()
      if (fixture === failed || fixture === untimed) await page.keyboard.press('Escape')
      else await drawer.locator('.el-drawer__close-btn').click()
      await drawer.waitFor({ state: 'hidden' })
      console.log('PASS', caseName)
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
}
