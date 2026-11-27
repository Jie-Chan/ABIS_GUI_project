import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { stubHealth } from './host-overview-fixture.mjs'
const base = new URL(process.env.ABIS_PREVIEW_URL || 'http://127.0.0.1:5186').origin
assert.match(await (await fetch(`${base}/src/api/index.js`)).text(), /"VITE_USE_MOCK": "true"/)
const out = process.env.ABIS_QA_OUTPUT_DIR || './qa-output/log-ids'
await fs.mkdir(out, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, locale: 'zh-CN', reducedMotion: 'reduce' })
const healthEndpoint = await stubHealth(page, base)
page.setDefaultTimeout(10000)
const checks = [], errors = [], backendRequests = []
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
page.on('request', r => { const u=new URL(r.url()); if(['xhr','fetch'].includes(r.resourceType()) && u.origin + u.pathname !== healthEndpoint && (u.origin!==base || /^\/(abis-admin|admin-api)(\/|$)/.test(u.pathname))) backendRequests.push(r.url()) })
const pass=s=>{checks.push(s);console.log('PASS',s)}
const loaded=()=>page.waitForFunction(()=>!document.querySelector('.el-loading-mask,.el-button.is-loading'))
const button=name=>page.getByRole('button',{name,exact:true})
const user=page.getByPlaceholder('输入完整申请人 ID',{exact:true}),request=page.getByPlaceholder('输入完整业务请求 ID',{exact:true})
const search=async()=>{await button('查询').click();await loaded()}
const reset=async()=>{await button('重置').click();await loaded()}
const ids=logicalColumn=>page.locator(`.request-table .el-table__body .el-table__row td:nth-child(${logicalColumn===1?2:1}) .log-id`).allTextContents()
try{
 await page.goto(`${base}/login`);await page.locator('.login-content input').nth(0).fill('admin');await page.locator('.login-content input').nth(1).fill('admin123')
 await button('登录').click();await page.waitForURL('**/monitor');await loaded()
 await page.getByRole('menuitem',{name:'日志查询',exact:true}).click();await page.waitForURL('**/logs');await loaded()
 await page.evaluate(async()=>{const api=(await import('/src/api/index.js')).default;window.originalLogs=api.listLogs;window.logQueries=[];api.listLogs=async q=>{window.logQueries.push({...q});return window.originalLogs(q)}})
 await user.fill(' U001 ');await user.press('Enter');await loaded()
 assert.deepEqual(await ids(1),['U001','U001','U001','U001']);assert.equal(await page.evaluate(()=>window.logQueries.at(-1).userId),'U001');assert.equal(await page.evaluate(()=>window.logQueries.length),1)
 pass('user ID trims whitespace and Enter submits exactly once, preserving U001 as an exact string')
 await reset();await page.locator('.el-pagination__sizes .el-select').click();await page.getByRole('option',{name:'10 条/页',exact:true}).click();await loaded()
 await page.locator('.el-pager .number').filter({hasText:/^2$/}).click();await loaded()
 assert.equal(await page.evaluate(()=>window.logQueries.at(-1).page),2)
 const downloading=page.waitForEvent('download');await button('导出 CSV').click();await(await downloading).saveAs(`${out}/all.csv`)
 const lines=(await fs.readFile(`${out}/all.csv`,'utf8')).trim().split(/\r?\n/)
 assert.equal(lines.length,46);assert.match(lines[0],/请求 ID,申请人 ID/)
 const fullIds = await page.evaluate(async () => (await window.originalLogs({ pageSize: 100 })).items.map(row => row.requestId))
 assert.deepEqual(lines.slice(1).map(line => line.split(',')[2].slice(1, -1)), fullIds)
 pass('pagination uses ten rows while CSV exports all 45 requests in the applied order')
 await user.fill('U002');await search();assert.equal(await page.evaluate(()=>window.logQueries.at(-1).page),1);assert.deepEqual(await ids(1),['U002','U002','U002'])
 await request.fill('REQ-00000006');await search();assert.deepEqual(await ids(2),['REQ-00000006'])
 const detail=page.getByRole('dialog',{name:'请求详情',exact:true})
 await page.locator('.request-table .el-table__row td:first-child .log-id').dblclick()
 assert.equal(await page.evaluate(()=>window.getSelection().toString()),'REQ-00000006')
 assert.equal(await detail.isVisible(),false)
 await button('查看详情').click();assert.match(await detail.innerText(),/U002/)
 await detail.locator('.el-drawer__close-btn').click();await detail.waitFor({state:'hidden'})
 await user.fill('U001');await search();await page.getByText('暂无匹配记录',{exact:true}).waitFor()
 await user.fill('');await search();assert.equal(await page.locator('.request-table .el-table__row').count(),1)
 pass('user/request IDs intersect, new queries reset pages, request-only search returns one logical request and detail retains the IDs')
 await request.fill('REQ-0000000');await search();await page.getByText('暂无匹配记录',{exact:true}).waitFor()
 await request.fill('REQ-00000011');await user.fill('U006');await button('更多筛选').click();await page.locator('.log-result-filter .el-select').click();await page.getByRole('option',{name:'失败',exact:true}).click();await search()
 assert.equal(await page.locator('.request-table .el-table__row').count(),1)
 pass('partial request IDs never match and exact IDs combine with business-result filters')
 await reset();await page.locator('.el-pagination__sizes .el-select').click();await page.getByRole('option',{name:'20 条/页',exact:true}).click();await loaded();assert.equal(await user.inputValue(),'');assert.equal(await request.inputValue(),'');assert.equal(await page.locator('.request-table .el-table__row').count(),20)
 assert.match(await page.locator('.logs-page .el-pagination__total').innerText(), /45/)
 pass('reset clears both IDs and restores the full 45-request result')
 await page.evaluate(async()=>{const api=(await import('/src/api/index.js')).default;const row=structuredClone((await window.originalLogs({requestId:'REQ-00000001'})).items[0]);row.stages[0].events.find(e=>e.kind==='RECEIVED').payload.userId=null;api.listLogs=async q=>({total:q.requestId===row.requestId?1:0,items:q.requestId===row.requestId?[row]:[]})})
 await request.fill('REQ-00000001');await search();assert.deepEqual(await ids(1),['—']);assert.deepEqual(await ids(2),['REQ-00000001']);await button('查看详情').click();const idOnly=page.getByRole('dialog',{name:'请求详情',exact:true});assert.equal(await idOnly.locator('.request-summary .log-id').first().innerText(),'REQ-00000001');await idOnly.locator('.el-drawer__close-btn').click();await idOnly.waitFor({state:'hidden'});await request.fill('')
 await page.evaluate(async()=>{const api=(await import('/src/api/index.js')).default;const row=structuredClone((await window.originalLogs({requestId:'REQ-00000001'})).items[0]);row.stages[0].events.find(e=>e.kind==='RECEIVED').payload.userId=null;row.requestId=null;api.listLogs=async()=>({total:1,items:[row]})})
 await search();assert.deepEqual(await ids(1),['—']);assert.deepEqual(await ids(2),['—'])
 await button('查看详情').click();const missing=page.getByRole('dialog',{name:'请求详情',exact:true});assert.deepEqual((await missing.locator('.request-summary .log-id').allTextContents()).slice(0,2),['—','—'])
 await missing.locator('.el-drawer__close-btn').click();await missing.waitFor({state:'hidden'})
 await page.evaluate(async()=>{(await import('/src/api/index.js')).default.listLogs=window.originalLogs});await reset()
 pass('optional omitted userId and missing historical requestId show placeholders without adding extra default rows')
 assert.equal(await page.locator('.filter-row--secondary').isVisible(),false)
 for(const width of [1920,1366,1024,768,390,320]){
  await page.setViewportSize({width,height:width<768?844:1000});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`overflow ${width}`)
  for(const input of [user,request]){const b=await input.boundingBox();assert.ok(b.x>=0&&b.x+b.width<=width)}
  if(width===1366)assert.ok((await page.locator('.request-table').boundingBox()).y<=430)
  if([1366,390].includes(width))await page.screenshot({path:`${out}/logs-${width}.png`,fullPage:true})
 }
 pass('both ID filters fit 320–1920px with More filters collapsed')
 assert.deepEqual(errors,[]);assert.deepEqual(backendRequests,[]);pass('zero browser errors and zero real-backend requests')
 await fs.writeFile(`${out}/report.json`,JSON.stringify({checks,errors,backendRequests},null,2));console.log(`COMPLETE ${checks.length} checks`)
}catch(e){await page.screenshot({path:`${out}/failure.png`,fullPage:true});console.error(e);process.exitCode=1}finally{await browser.close()}
