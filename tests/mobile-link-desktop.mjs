// Real desktop and isolated profile, simulated companion IPC. No pairing
// secrets, personal projects, network, phones or cloud models are used.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync(fs.mkdtempSync('qa/link-ui-'))
const project=path.join(base,'Project'),data=path.join(base,'TechCode')
fs.mkdirSync(project)
const profile=new Store(data,project)
profile.change({autoModels:false,autoTitles:false,theme:'light',language:'zh-CN',seenHighlights:'2.9.3'})
profile.ledger?.close()
const dev=process.argv.includes('--dev')
const app=await _electron.launch({
  executablePath:path.resolve(dev?'node_modules/electron/dist/electron.exe':'out/TechCode/TechCode.exe'),
  args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden','--force-device-scale-factor=1.25'],
  env:{...process.env,USERPROFILE:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}
})
try{
  const w=await app.firstWindow(),win=await app.browserWindow(w)
  w.setDefaultTimeout(8000)
  await win.evaluate(b=>{b.webContents.setBackgroundThrottling(false);b.setBounds({x:8,y:24,width:920,height:620});b.showInactive()})
  await w.emulateMedia({reducedMotion:'reduce'})
  const button=(name,p=w)=>p.getByRole('button',{name,exact:true})
  await w.locator('.whatsNew').waitFor()
  // Only this test window receives these responses. Never contact a relay.
  await win.evaluate(b=>{
    const connections=[{id:'local',name:'Ollama',token:'fixture',selectable:true,verified:true,count:1}]
    const off=()=>({state:'off',connections})
    const mock=globalThis.fixture={status:off(),decisions:[],opens:[]}
    b.webContents.ipc.handle('local-app',(_,op,a)=>{
      if(op==='init')return {value:{projects:['sample'],project:'sample'}}
      if(op==='accountStatus')return {value:{}}
      if(op==='mobilePair'){
        mock.opens.push(a)
        mock.status={state:'scan',name:a.name||'plain-34',automatic:a.automatic,all:a.all,root:a.project,
          allowed:a.control?['Ollama']:[],control:a.control,expires:Date.now()+120000,
          qr:'<svg viewBox="0 0 48 48"><text y="27" x="2" font-size="9">TEST</text></svg>'}
      }else if(['mobileAllowName','mobileRejectName'].includes(op)){
        if(a.requestId!==mock.status.nameRequest)return {error:'Stale request'}
        mock.decisions.push([op,a])
        if(op==='mobileAllowName')mock.status.pin='00000001'
        else {mock.status.name='';mock.status.nameError='declined'}
        mock.status.nameRequest=''
      }else if(op==='mobileRevoke')mock.status=off()
      else if(op==='mobileConfirm'&&a.code===mock.status.code)mock.status={...mock.status,state:'proof',code:null,verificationCode:'0056',attemptsLeft:5,expires:Date.now()+300000}
      else if(op!=='mobileStatus')return {error:'Unexpected operation'}
      return {value:mock.status}
    })
  })
  const panel=w.locator('[data-service="companion"]')
  const open=()=>button('生成配对码',panel).click()
  const revoke=()=>button('断开并撤销',panel).click()
  const update=state=>app.evaluate((_,state)=>{Object.assign(globalThis.fixture.status,state)},state)
  const fit=async()=>{
    const {over,field}=await panel.evaluate(p=>{
      const input=p.querySelector('.relayNameField input')
      return {over:p.scrollWidth-p.clientWidth,field:input?.getBoundingClientRect().height}
    })
    assert(over<2&&(!field||field<=59))
  }
  await button('设置手机接力').click()
  await panel.waitFor()
  const name=panel.getByLabel('配对名',{exact:true})
  await name.waitFor()
  await fit()
  assert.equal(await button('单个项目',panel).getAttribute('aria-pressed'),'true')
  assert.equal(await button('全部项目',panel).getAttribute('aria-pressed'),'false')
  assert.equal(await panel.getByLabel('共享项目').inputValue(),'sample')
  await button('全部项目',panel).click()
  assert.equal(await button('全部项目',panel).getAttribute('aria-pressed'),'true')
  await name.fill('!bad')
  assert(await button('生成配对码',panel).isDisabled())
  await name.fill('Office-19')
  await button('3 天',panel).click()
  await button('全选',panel).click()
  await panel.getByText(/文字草稿会双向同步/).waitFor()
  await open()
  await panel.getByText('office-19',{exact:true}).waitFor()
  assert.equal(await panel.locator('.pairQr svg').count(),1)
  assert.equal(await panel.locator('.relayRequest strong').count(),0)
  await panel.getByText(/用配对名连接.*8 位码/).waitFor()
  assert.equal(await button('显示配对码',panel).count(),0)
  await update({nameRequest:'first'})
  await button('拒绝',panel).click()
  await panel.locator('.relayRequest').waitFor({state:'hidden'})
  await panel.getByText(/已拒绝申请，二维码仍有效/).waitFor()
  await fit()
  assert.equal(await panel.locator('.pairQr svg').count(),1)
  assert.equal(await panel.locator('.relayRequest strong').count(),0)
  await revoke()
  await name.fill('')
  await button('7 天',panel).click()
  await button('单个项目',panel).click()
  await open()
  await panel.getByText('plain-34',{exact:true}).waitFor()
  await update({nameRequest:'second'})
  await button('显示配对码',panel).waitFor()
  await fit()
  await capture(app,w,'pair-request-fixture')
  await button('显示配对码',panel).click()
  await panel.getByText('00000001',{exact:true}).waitFor()
  assert.equal(await panel.locator('.pairQr svg').count(),1)
  await update({state:'pending',name:null,pin:null,qr:null,code:'000002'})
  await button('数字一致，允许连接',panel).click()
  await panel.locator('[data-pair-proof]').waitFor()
  assert.equal(await panel.getByText('手机已连接',{exact:true}).count(),0)
  await fit()
  await update({state:'online',verificationCode:null,leaseUntil:Date.now()+86400000*3})
  await panel.getByText('手机已连接',{exact:true}).waitFor()
  await panel.getByText(/允许重连至/).waitFor()
  assert.equal(await panel.locator('.relayRequest,.pairQr').count(),0)
  await revoke()
  const {decisions,opens}=await app.evaluate(()=>globalThis.fixture)
  assert.deepEqual(decisions,[['mobileRejectName',{requestId:'first'}],['mobileAllowName',{requestId:'second'}]])
  assert.deepEqual(opens.map(a=>[a.all,a.days,a.name,a.project,a.control]),[
    [true,3,'office-19',undefined,true],[false,7,'','sample',false]
  ])
  await open()
  await update({name:null})
  await panel.getByText(/正在等待配对名/).waitFor()
  await update({name:null,nameError:'unavailable'})
  await panel.getByText(/配对名暂不可用/).waitFor()
  assert.equal(await panel.locator('.pairQr svg').count(),1)
  await revoke()
  await name.waitFor()
  await panel.locator('.relayChoice[aria-expanded]').click()
  await panel.locator('.relayMode').getByRole('button',{name:'专属中继'}).click()
  const endpoint=panel.getByRole('textbox',{name:'中继地址',exact:true}),host=panel.getByLabel('本次启用本机接力')
  await endpoint.fill('https://example.invalid')
  assert(await button('生成配对码',panel).isDisabled())
  await panel.getByText(/受支持的 HTTPS/).waitFor()
  await endpoint.fill('https://tc-link.example.invalid')
  assert(!await host.isChecked())
  await host.check()
  await panel.getByText(/仅监听本机/).waitFor()
  await endpoint.fill('https://test.lab.ts.net')
  assert(!await host.isChecked(),'local gateway must be selected again for a different host')
  await host.check()
  await endpoint.fill('https://fixture.sample.workers.dev')
  assert.equal(await host.count(),0)
  assert(await button('生成配对码',panel).isEnabled())
  await open()
  await panel.getByText(/专属中继仅支持扫码/).waitFor()
  assert.equal(await app.evaluate(()=>globalThis.fixture.opens.at(-1).localHub),false)
  assert.equal(await panel.locator('.pairQr svg').count(),1)
  assert.equal(await panel.locator('.relayInvitationName > b,.relayRequest').count(),0)
  await fit()
  await revoke()
  await win.evaluate(b=>b.webContents.ipc.removeHandler('local-app'))
  console.log('Mobile Link desktop UI with stubbed IPC: scope, days, QR fallback, denial, PIN, final confirmation and revocation OK')
}finally{await app.close()}
