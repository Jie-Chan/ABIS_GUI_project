import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const base=new URL(process.env.ABIS_PREVIEW_URL || 'http://127.0.0.1:5186').origin
const out=process.env.ABIS_QA_OUTPUT_DIR || './qa-output'
const adapterSource=await(await fetch(`${base}/src/api/index.js`)).text()
assert.match(adapterSource,/\"VITE_USE_MOCK\": \"true\"/)
assert.doesNotMatch(adapterSource,/createHybrid/)
await fs.mkdir(out,{recursive:true})
const browser=await chromium.launch()
const context=await browser.newContext({viewport:{width:1600,height:1000},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'})
const page=await context.newPage()
page.setDefaultTimeout(10000)
const checks=[],errors=[],backendRequests=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
page.on('request',r=>{if(['xhr','fetch'].includes(r.resourceType())&&new URL(r.url()).origin!==base)backendRequests.push(r.url())})
const pass=s=>{checks.push(s);console.log('PASS',s)}
const waitLoaded=async()=>{await page.waitForFunction(()=>!document.querySelector('.el-loading-mask,.el-button.is-loading'))}
const noOverflow=async name=>{
 const widths=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}))
 assert.ok(widths.scroll<=widths.client+1,`${name}: ${JSON.stringify(widths)}`)
 pass(`${name}: no page overflow`)
}
const snap=async name=>{await page.waitForFunction(()=>!document.querySelector('.el-message'));await page.screenshot({path:`${out}/${name}.png`,fullPage:true})}
const settings=page.locator('.settings-nav-trigger')
const nav=async(name,path)=>{
 if(path==='monitor'){
   name='服务状态'
   await page.getByRole('button',{name:'监控',exact:true}).click()
 }
 if(['threshold','accounts'].includes(path)){
   const submenu=page.getByRole('menuitem',{name,exact:true})
   if(!await submenu.isVisible())await settings.click()
 }
 await page.getByRole('menuitem',{name,exact:true}).click()
 await page.waitForURL(`**/${path}`)
 await waitLoaded()
}
const cancel=async()=>{
 await page.locator('.el-message-box').getByRole('button',{name:'取消',exact:true}).click()
 await page.locator('.el-message-box').waitFor({state:'hidden'})
}
const login=async(username,password)=>{
 await page.locator('.login-content input').nth(0).fill(username)
 await page.locator('.login-content input').nth(1).fill(password)
 await page.getByRole('button',{name:'登录',exact:true}).click()
 await page.waitForURL('**/monitor');await waitLoaded()
}
const openLogout=async()=>{
 await page.getByRole('button',{name:'账户菜单',exact:true}).click()
 await page.getByRole('menuitem',{name:'退出登录',exact:true}).click()
}
const checkHeader=async label=>{
 // 调整视口后等待重绘，避免读到媒体查询应用过程中的中间布局。
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
 const layout=await page.evaluate(()=>{
   const nav=document.querySelector('.primary-navigation')
   const rect=element=>{const r=element.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}}
   const items=[...nav.querySelectorAll('.el-menu-item,.settings-trigger')].map(rect)
   return {width:innerWidth,nav:rect(nav),brand:rect(document.querySelector('.brand')),user:rect(document.querySelector('.user')),
     first:items[0],center:(items[0].left+items.at(-1).right)/2,scrolls:nav.scrollWidth>nav.clientWidth+1,
     font:getComputedStyle(nav.querySelector('.el-menu-item')).fontSize}
 })
 assert.equal(layout.font,layout.width<=600?'14px':'15px')
 if(!layout.scrolls)assert.ok(Math.abs(layout.center-layout.width/2)<1,`${label}: navigation is not centered: ${JSON.stringify(layout)}`)
 if(layout.width>1200){
   assert.ok(layout.nav.left>=layout.brand.right+8,`${label}: navigation overlaps brand`)
   assert.ok(layout.nav.right<=layout.user.left-8,`${label}: navigation overlaps account controls`)
 }else{
   assert.ok(layout.nav.top>=Math.max(layout.brand.bottom,layout.user.bottom),`${label}: navigation must have its own row: ${JSON.stringify(layout)}`)
   assert.ok(layout.first.left>=layout.nav.left-1,`${label}: first menu item is clipped`)
 }
 pass(`${label}: readable navigation centered when it fits, no control overlap`)
}
const checkConfirmation=async label=>{
 const box=page.locator('.el-message-box')
 await box.waitFor()
 const bounds=await box.boundingBox()
 assert.ok(Math.abs(bounds.width-Math.min(420,page.viewportSize().width-32))<1,`${label}: incorrect confirmation width ${bounds.width}`)
 assert.ok(Math.abs(bounds.x+bounds.width/2-page.viewportSize().width/2)<1)
 assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1),`${label}: confirmation content overflows`)
 pass(`${label}: compact centered confirmation fits the viewport`)
}
try{
 await page.goto(`${base}/login`)
 await page.getByRole('heading',{name:'ABIS 管理控制台',exact:true}).waitFor()
 assert.equal(await page.getByText('欢迎登录',{exact:true}).count(),0)
 assert.equal(await page.locator('.preview-footer,.login-content input[placeholder]').count(),0)
 const bounds=await page.locator('.login-content').boundingBox()
 assert.ok(Math.abs(bounds.x+bounds.width/2-800)<1)
 assert.equal(await page.locator('.login-card,.login-brand-panel').count(),0)
 pass('login form centered, no split panel or floating card')
 await snap('01-login')
 await noOverflow('login desktop')
 await page.getByRole('button',{name:'登录',exact:true}).click()
 await page.locator('#login-username-error').getByText('请输入用户名',{exact:true}).waitFor()
 await page.locator('#login-password-error').getByText('请输入密码',{exact:true}).waitFor()
 await page.locator('#login-username:focus').waitFor()
 pass('login required-field validation')
 await page.locator('.login-content input').nth(0).fill('admin')
 await page.locator('.login-content input').nth(1).fill('invalid')
 await page.getByRole('button',{name:'登录',exact:true}).click()
 await page.getByText('用户名或密码错误',{exact:true}).waitFor()
 assert.match(page.url(),/login/)
 pass('wrong password remains rejected')
 await login('admin','admin123')
 assert.deepEqual(await page.locator('.status-overview dd').allTextContents(),['10','8','1','1'])
 assert.equal(await page.locator('.primary-navigation > .el-menu > .el-menu-item').count(),3)
 assert.equal(await page.locator('.monitor-trigger').count(),1)
 assert.equal(await settings.count(),1)
 assert.equal(await page.locator('.aside').count(),0)
 pass('admin sees three primary links plus Monitoring and Settings; monitoring counts use normal/abnormal totals')
 await checkHeader('desktop at 1600px')
 for(const width of [1251,1250,1001,1000]){
   await page.setViewportSize({width,height:1000})
   await checkHeader(`header breakpoint at ${width}px`)
 }
 await page.setViewportSize({width:1600,height:1000})
 await page.locator('.storage-row').filter({hasText:'postgresql-1'}).waitFor()
 await page.evaluate(async()=>{await(await import('/src/stores/monitor.js')).useMonitorStore().refresh()});await waitLoaded()
 await page.locator('.storage-row').filter({hasText:'postgresql-1'}).waitFor()
 pass('monitor instances stay directly visible before and after refresh')
 await snap('02-monitor')
 await noOverflow('monitor desktop')
 // Keyboard access to Settings, followed by route selection and active-state validation.
 await settings.focus();await page.keyboard.press('Enter')
 await page.getByRole('menuitem',{name:'账户管理',exact:true}).waitFor()
 pass('Settings submenu opens by keyboard')
 await nav('账户管理','accounts')
 assert.ok(await page.locator('.primary-navigation .settings-trigger.is-active').count())
 const headers=await page.locator('.el-table__header th .cell').allTextContents()
 assert.deepEqual(headers.map(t=>t.trim()),['账户 ID','用户名','姓名','角色','启用状态','创建时间','最近登录时间','操作'])
 const first=page.locator('.el-table__row').first()
 assert.equal((await first.locator('td').nth(0).innerText()).trim(),'1')
 assert.equal((await first.locator('td').nth(3).innerText()).trim(),'管理员')
 assert.equal((await first.locator('td').nth(5).innerText()).trim(),'2026-08-01 09:12:00')
 assert.equal((await first.locator('td').nth(6).innerText()).trim(),'2026-09-14 08:31:22')
 pass('account columns show creation and last login, with translated roles')
 await snap('03-accounts')
 await settings.click();await page.getByRole('menuitem',{name:'账户管理',exact:true}).waitFor()
 await snap('04-settings-open')
 await settings.click()
 // Supply requested timestamps through the adapter in this browser only, without changing source.
 await page.evaluate(async()=>{
   const api=(await import('/src/api/index.js')).default
   window.originalListAccounts=api.listAccounts
   api.listAccounts=async(...args)=>{
     const data=await window.originalListAccounts(...args)
     return {...data,items:data.items.map((r,i)=>i===0?{...r,createAt:'2026-10-01 01:02:03',updateAt:'2026-10-27 04:05:06'}:r)}
   }
 })
 await page.getByRole('button',{name:'查询',exact:true}).click();await waitLoaded()
 assert.equal((await first.locator('td').nth(5).innerText()).trim(),'2026-10-01 01:02:03')
 assert.equal((await first.locator('td').nth(6).innerText()).trim(),'2026-09-14 08:31:22')
 assert.ok(!(await first.innerText()).includes('2026-10-27 04:05:06'))
 await page.evaluate(async()=>{(await import('/src/api/index.js')).default.listAccounts=window.originalListAccounts})
 pass('legacy createAt is displayed and updateAt is omitted from the account table')
 await page.getByPlaceholder('搜索用户名或姓名',{exact:true}).fill('ops.zhang')
 await page.getByRole('button',{name:'查询',exact:true}).click();await waitLoaded()
 assert.equal(await page.locator('.el-table__row').count(),1)
 for(const action of ['删除','禁用','重置密码']){
   if(action !== '禁用') {
     await page.getByRole('button',{name:'更多：ops.zhang',exact:true}).click()
     await page.getByRole('menuitem',{name:action,exact:true}).click()
   } else await page.getByRole('button',{name:action,exact:true}).click()
   await checkConfirmation(`${action} at 1600px`)
   if(action==='禁用'){
     assert.equal(await page.locator('.confirmation-details p').count(),1)
     await snap('confirmation-disable')
   }
   const box=page.locator('.el-message-box')
   const decision=action==='重置密码'?action:`${action}账户`
   assert.equal(await box.getByRole('button',{name:decision,exact:true}).count(),1)
   assert.ok(await box.getByRole('button',{name:'取消',exact:true}).evaluate(node=>node===document.activeElement))
   await page.keyboard.press('Enter')
   await box.waitFor({state:'hidden'})
 }
 assert.ok(await page.getByText('启用',{exact:true}).isVisible())
 assert.equal(await page.locator('.el-table__row').count(),1)
 pass('account search and cancellation of delete/disable/password reset')
 await page.getByRole('button',{name:'新建账户',exact:true}).click()
 await page.getByRole('dialog').getByRole('button',{name:'确定',exact:true}).click()
 await page.getByText('请填写用户名、姓名并选择角色',{exact:true}).waitFor()
 await page.getByRole('dialog').locator('input').nth(0).fill('ui.v2')
 await page.getByRole('dialog').locator('input').nth(1).fill('界面验证账户')
 await page.getByRole('dialog').getByRole('button',{name:'确定',exact:true}).click()
 await page.locator('.el-message-box').getByRole('button',{name:'确定',exact:true}).click()
 await page.getByText('账户已创建',{exact:true}).waitFor()
 await page.getByRole('dialog',{name:'账户创建结果',exact:true}).getByRole('button',{name:'关闭',exact:true}).click()
 await page.getByPlaceholder('搜索用户名或姓名',{exact:true}).fill('ui.v2')
 await page.getByRole('button',{name:'查询',exact:true}).click();await waitLoaded()
 assert.ok(await page.getByText('ui.v2',{exact:true}).isVisible())
 await page.getByRole('button',{name:'编辑',exact:true}).click()
 await page.getByRole('dialog').locator('input').nth(1).fill('界面验证账户二')
 await page.getByRole('dialog').getByRole('button',{name:'确定',exact:true}).click()
 await page.locator('.el-message-box').getByRole('button',{name:'确定',exact:true}).click()
 await page.getByText('账户已更新',{exact:true}).waitFor()
 pass('creation/edit validation, confirmations and Mock writes work')
 await page.getByRole('button',{name:'更多：ui.v2',exact:true}).click()
 await page.getByRole('menuitem',{name:'删除',exact:true}).click()
 await page.locator('.el-message-box').getByRole('button',{name:'删除账户',exact:true}).click()
 await page.getByText('账户已删除',{exact:true}).waitFor()
 await nav('阈值配置','threshold')
 const originThresholds=await page.evaluate(async()=>(await import('/src/api/index.js')).default.getThresholds())
 const face=page.locator('.threshold-field input').first()
 assert.ok(await page.getByRole('button',{name:'保存修改',exact:true}).isDisabled())
 await face.fill('59');await face.blur()
 assert.ok(await page.getByRole('button',{name:'保存修改',exact:true}).isDisabled())
 await page.getByText(/不得低于协议生效下限/).first().waitFor()
 assert.equal(await page.locator('.el-message-box:visible').count(),0)
 await page.getByRole('button',{name:'填入默认值',exact:true}).click()
 assert.equal(await face.inputValue(),'60')
 await page.getByRole('button',{name:'保存修改',exact:true}).click()
 await checkConfirmation('threshold confirmation')
 const thresholdConfirmation=page.getByRole('dialog',{name:'保存阈值修改？',exact:true})
 await thresholdConfirmation.waitFor()
 assert.deepEqual(await thresholdConfirmation.locator('.confirmation-details p').allTextContents(),[
   `人脸 1:N 查重相似度阈值：${originThresholds.face} → 60`,
   `指纹 1:N 查重相似度阈值：${originThresholds.finger} → 60`,
 ])
 assert.equal(await thresholdConfirmation.locator('.confirmation-question').count(),0)
 assert.deepEqual((await thresholdConfirmation.locator('.el-message-box__btns button').allTextContents()).map(text=>text.trim()),['取消','保存'])
 await cancel()
 assert.equal(await face.inputValue(),'60')
 await page.getByRole('button',{name:'保存修改',exact:true}).click()
 await thresholdConfirmation.getByRole('button',{name:'保存',exact:true}).click();await waitLoaded()
 assert.ok(await page.getByRole('button',{name:'保存修改',exact:true}).isDisabled())
 pass('threshold validation, fill-only defaults, cancelled confirmation and explicit save')
 await nav('日志查询','logs')
 assert.equal(await page.locator('.primary-navigation .settings-trigger.is-active').count(),0)
 await page.getByRole('button',{name:'查看详情',exact:true}).first().click()
 await page.getByRole('dialog',{name:'请求详情'}).waitFor()
 await page.getByRole('dialog',{name:'请求详情'}).locator('.el-drawer__close-btn').click()
 const logDownload=page.waitForEvent('download')
 await page.getByRole('button',{name:'导出 CSV',exact:true}).click()
 assert.match((await logDownload).suggestedFilename(),/^abis_api_logs.*\.csv$/)
 pass('primary navigation resets Settings highlight; log detail and export remain functional')
 await nav('审计查询','audits')
 await page.getByRole('button',{name:'查看详情',exact:true}).first().click()
 await page.getByRole('dialog',{name:'审计记录详情'}).waitFor()
 await page.getByRole('dialog').locator('.el-dialog__headerbtn').click()
 const auditDownload=page.waitForEvent('download')
 await page.getByRole('button',{name:'导出 CSV',exact:true}).click()
 assert.match((await auditDownload).suggestedFilename(),/^abis_audit.*\.csv$/)
 pass('audit navigation, detail and export')
 for(const width of [1280,1024,768,390,320]){
   await page.setViewportSize({width,height:900})
   for(const [name,path] of [['服务状态监控','monitor'],['申请人列表','applicants'],['阈值配置','threshold'],['账户管理','accounts'],['日志查询','logs'],['审计查询','audits']]){
     await nav(name,path)
     if(path==='monitor')await checkHeader(`header at ${width}px`)
     await noOverflow(`${path} at ${width}px`)
     if(width===390&&path==='accounts'){
       const unmasked=await page.evaluate(()=>{
         const cell=document.querySelector('.el-table__body .el-table__row td:nth-child(2)')
         const r=cell.getBoundingClientRect()
         return cell.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
       })
       assert.ok(unmasked)
       pass('mobile username remains readable without fixed-action-column overlap')
     }
     if(width===390&&['monitor','accounts'].includes(path))await snap(`mobile-${path}`)
   }
 }
 await openLogout();await checkConfirmation('logout at 320px');await cancel()
 assert.match(page.url(),/audits/)
 await openLogout()
 await page.locator('.el-message-box').getByRole('button',{name:'确定',exact:true}).click()
 await page.waitForURL('**/login')
 pass('logout cancellation and confirmation')
 for(const width of [390,320]){
   await page.setViewportSize({width,height:844})
   const b=await page.locator('.login-content').boundingBox()
   assert.ok(Math.abs(b.x+b.width/2-width/2)<1)
   await noOverflow(`login centered at ${width}px`)
 }
 await page.setViewportSize({width:390,height:844});await snap('mobile-login')
 await login('ops.zhang','ops123')
 assert.equal(await settings.count(),1)
 assert.equal(await page.locator('.primary-navigation > .el-menu > .el-menu-item').count(),3)
 await nav('阈值配置','threshold')
 await page.evaluate(async()=>{await document.querySelector('#app').__vue_app__.config.globalProperties.$router.push('/accounts')})
 await page.waitForURL('**/monitor')
 assert.equal(await page.getByRole('menuitem',{name:'账户管理',exact:true}).count(),0)
 pass('operator can configure thresholds and cannot navigate to account management')
 assert.deepEqual(errors,[]);assert.deepEqual(backendRequests,[])
 pass('zero browser errors and zero real-backend requests')
 await fs.writeFile(`${out}/report.json`,JSON.stringify({checks,errors,backendRequests},null,2))
 console.log(`COMPLETE ${checks.length} checks`)
}catch(e){
 await page.screenshot({path:`${out}/failure.png`,fullPage:true})
 await fs.writeFile(`${out}/failure.txt`,`${e.stack}\n${JSON.stringify(errors)}`)
 console.error(e);process.exitCode=1
}finally{await browser.close()}
