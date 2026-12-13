// Local fixture with synthetic model choices. No provider, credentials or personal traffic.
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {endpoint,hex,random} from './channel.mjs'
import {createServer} from 'node:http'
import {WebSocketServer} from 'ws'
import fs from 'node:fs'
import QRCode from 'qrcode'
import assert from 'node:assert/strict'
const client=(await build({entryPoints:['companion/mobile.mjs'],platform:'browser',bundle:true,minify:true,write:false})).outputFiles[0].text
const page=fs.readFileSync('companion/mobile.html'),icon=fs.readFileSync('assets/xiaohong.png')
fs.mkdirSync('qa',{recursive:true})
const received=[],external=[],errors=[]
const server=createServer((req,res)=>{
 const kind=req.url==='/client.js'?'text/javascript':req.url==='/'?'text/html':'image/png'
 res.setHeader('Content-Type',kind+';charset=utf-8')
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self' ws://127.0.0.1:"+server.address().port+"; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
 res.end(kind==='image/png'?icon:kind==='text/javascript'?client:page)
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const host=endpoint(),origin='http://127.0.0.1:'+server.address().port
const wss=new WebSocketServer({server})
let latest,allow=false,awaitApproval=false
const rows=[{id:'a',provider:'local',title:'手机对话甲'},{id:'b',provider:'local',title:'电脑原对话 · 整理文件并回传'},{id:'c',provider:'deepseek',title:'海外用户测试',archived:true}]
const providers=[
 {id:'local',name:'本机模型',models:[{id:'qwen',name:'Qwen 3.5 · 4B',levels:['none','enabled'],effort:'none'}]},
 {id:'deepseek',name:'DeepSeek',models:[
  {id:'flash',name:'DeepSeek V4 Flash',levels:['none','low','high','max'],effort:'high'},
  {id:'pro',name:'DeepSeek V4 Pro · 示例长名称大上下文',levels:['none','low','medium','high','xhigh','max'],effort:'medium'}]},
]
const local={provider:'local',model:'qwen',effort:'none'}
const remote={provider:'deepseek',model:'pro',effort:'max'}
let selection=local,active=false,noModels=false
const channels=new Map()
wss.on('connection',ws=>{
 const [,room]=ws.protocol.split('.')
 let channel=channels.get(room)
 ws.on('message',data=>{
  channel??=host.connect(hex(data.subarray(0,32)),room,'host')
  channels.set(room,channel)
  const r=channel.open(data)
  received.push(r)
  function send(body){if(ws.readyState===1)ws.send(channel.seal(body))}
  latest={send,ws,code:channel.code}
  if(r.op==='hello')return send({paired:allow})
  if(r.op==='thread.list')return send({request:r.request,data:{rows,total:rows.length,project:{id:'test',name:'接力测试'},control:true}})
  if(r.op==='thread.history')return send({request:r.request,data:{turn:'abc',revision:'r',provider:r.thread==='b'||r.thread==='new-cloud'?'deepseek':'local',selection:noModels?null:r.thread==='b'?remote:selection,providers:noModels?[]:providers,reason:noModels?'尚未授权可用模型':'',items:[{id:'abc',model:'Qwen 3.5 · 4B',prompt:'帮我为手机网页端整理一份验收记录',answer:'已整理好，可以打开下面的文件查看。',state:awaitApproval?'running':'done',workers:[],tools:[['Read','完成'],['Write','完成']],files:[{i:0,name:'handoff.txt',verified:true}]}],canStart:r.thread!=='c'&&!active,mine:true,active,waiting:awaitApproval,approval:awaitApproval?{token:'test',call:'write',file:'工作目录/评审记录/第 4 阶段/测试报告 handoff.txt',after:'核实手机登录流程\n'.repeat(60)}:null,queue:[]}})
  if(r.op==='artifact.preview')return send({request:r.request,data:{text:'文件字节核对通过'}})
  if(r.op==='turn.start'){active=true;selection=r.selection;return send({request:r.request,data:{accepted:true,thread:r.selection.provider==='local'?'new-local':'new-cloud'}})}
  if(r.op==='turn.interrupt')active=false
  if(r.op==='approval.respond')awaitApproval=false
  send({request:r.request,data:{accepted:true}})
 })
})
const browser=await chromium.launch({channel:'msedge',headless:true})
const shot=(p,name)=>p.screenshot({path:'qa/mobile-ui-'+name+'.png'})
const fits=async p=>assert.equal(await p.evaluate(()=>[document.documentElement,document.body,document.querySelector('main')].every(e=>e.scrollWidth<=e.clientWidth+1)),true)
try{
 for(const width of [320,430,740,390]){
  const p=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width,height:width===320?568:width===740?360:844},deviceScaleFactor:1,colorScheme:width===430?'dark':'light'})
  p.on('request',r=>{if(!r.url().startsWith(origin+'/'))external.push(r.url().split('#')[0])})
  p.on('pageerror',e=>errors.push(e.name))
  p.setDefaultTimeout(5000)
  const button=name=>p.getByRole('button',{name,exact:true})
  await p.goto(origin)
  await shot(p,'home'+width)
  console.log('size',width,await p.evaluate(()=>[document.documentElement,document.body,document.querySelector('main')].map(e=>[e.clientWidth,e.scrollWidth])))
  await fits(p)
  await p.locator('#install').tap()
  await p.locator('#installGuide').waitFor()
  await button('知道了').tap()
  await p.evaluate(()=>{const ev=new Event('beforeinstallprompt',{cancelable:true});ev.prompt=async()=>{window.installRequested=true};window.dispatchEvent(ev)})
  await p.locator('#install').tap()
  assert(await p.evaluate(()=>window.installRequested))
  await p.locator('#photo').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('not-an-image')})
  await p.getByText('无法读取图片',{exact:false}).waitFor()
  await p.locator('#paste').tap()
  const codes='#phone.'+random()+'.'+(Date.now()+482*60000)+'.'+'R'.repeat(86)+'.'+host.pub
  await p.locator('#pairLink').fill('https://other.invalid/'+codes)
  await p.locator('#pairConfirm').tap()
  await p.getByText('请使用这台电脑',{exact:false}).waitFor()
  assert.equal(await p.locator('#pairLink').inputValue(),'')
  const url=origin+'/'+codes
  allow=false;selection=local;active=false;noModels=false
  if(width===390){
    const png=await QRCode.toBuffer(url,{width:800,margin:2})
    await p.locator('#photo').setInputFiles({name:'qr.png',mimeType:'image/png',buffer:png})
  }else if(width===320){
    await p.locator('#paste').tap()
    await p.locator('#pairLink').fill(url)
    await p.locator('#pairConfirm').tap()
  }else await p.goto(url)
  await p.getByText('等待电脑确认',{exact:true}).waitFor()
  assert.equal(await p.locator('#code').textContent(),latest.code)
  assert.equal(await p.evaluate(()=>location.hash),'')
  allow=true;latest.send({paired:true})
  await p.getByText('手机对话甲').waitFor()
  await shot(p,'list'+width)
  await p.getByText('手机对话甲').tap()
const pick=p.locator('#modelPicker'),dialog=p.locator('#modelDialog'),cloud=p.locator('#cloudDialog')
  const submit=button('发送')
  const count=()=>received.filter(r=>r.op==='turn.start').length
  const old=count()
  const levels=()=>p.locator('#effortOptions button[aria-pressed=true]').getAttribute('data-level')
  await pick.waitFor()
  assert.match(await pick.innerText(),/Qwen/)
  await pick.tap()
  assert.equal(await levels(),'none')
  await p.locator('#providerSelect').selectOption('deepseek')
  assert.equal(await levels(),'high')
  await p.locator('#modelSelect').selectOption('pro')
  assert.equal(await levels(),'medium')
  await p.locator('[data-level=max]').tap()
  assert.equal(await levels(),'max')
  await p.locator('#modelReset').tap()
  assert.equal(await levels(),'none')
  await p.locator('#providerSelect').selectOption('deepseek')
  await p.locator('#modelSelect').selectOption('pro')
  await p.locator('[data-level=max]').tap()
  await fits(p)
  assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1))
  await shot(p,'models'+width)
  if(width===390){
    await p.waitForTimeout(2200)
    assert.equal(await levels(),'max')
    assert(await dialog.isVisible())
  }
  await p.locator('#modelApply').tap()
  await p.locator('textarea').fill('模拟消息，请勿发送到真实供应商')
  await shot(p,'composer'+width)
  await submit.tap()
  await cloud.waitFor()
  assert.match(await cloud.innerText(),/不发送原对话历史/)
  await shot(p,'cloud'+width)
  await p.locator('#cloudCancel').tap()
  assert.equal(count(),old)
  await button('‹ 项目').tap()
  await p.getByText('电脑原对话',{exact:false}).tap()
  await pick.waitFor()
  assert.match(await pick.innerText(),/DeepSeek/)
  await p.locator('textarea').fill('同供应商模拟')
  await submit.tap()
  await cloud.waitFor()
  assert.match(await cloud.innerText(),/必要的对话历史/)
  await p.locator('#cloudCancel').tap()
  await button('‹ 项目').tap()
  await p.getByText('手机对话甲').tap()
  await pick.waitFor()
  assert.match(await pick.innerText(),/Qwen/)
  if(width===390){
    selection=null
    await p.getByText('请选择模型',{exact:true}).waitFor()
    assert(await submit.isDisabled())
    await pick.tap()
    assert(await p.locator('#modelReset').isDisabled())
    await p.locator('#modelApply').tap()
    assert(!await submit.isDisabled())
    selection=local
    await p.waitForTimeout(2300)
    await pick.tap()
    selection=remote
    await dialog.waitFor({state:'hidden'})
    assert.match(await pick.innerText(),/DeepSeek/)
    await submit.tap()
    await cloud.waitFor()
    selection=local
    await cloud.waitFor({state:'hidden'})
    assert.equal(count(),old)
    assert.match(await pick.innerText(),/Qwen/)
    noModels=true
    await p.getByText('尚未授权可用模型').waitFor()
    assert(await submit.isDisabled())
    noModels=false
    await p.getByText('尚未授权可用模型').waitFor({state:'hidden'})
    assert(!await submit.isDisabled())
    console.log('Changed desktop settings invalidate modal and stale approval; zero available models guard ok')
  }
  await pick.tap()
  await p.locator('#providerSelect').selectOption('deepseek')
  await p.locator('#modelSelect').selectOption('pro')
  await p.locator('[data-level=max]').tap()
  await p.locator('#modelApply').tap()
  await submit.tap()
  await p.locator('#cloudConfirm').tap()
  await button('排队发送').waitFor()
  assert.equal(count(),old+1)
  const turn=received.findLast(r=>r.op==='turn.start')
  assert.equal(turn.cloudConfirmed,true)
  assert.deepEqual(turn.selection,remote)
  assert(!await pick.count())
  assert.match(await p.locator('#taskModel').innerText(),/DeepSeek/)
  await shot(p,'running'+width)
  for(const [label,op] of [['插入','turn.steer'],['排队发送','turn.queue']]){
    await p.locator('textarea').fill('补充指令')
    await button(label).tap()
    {
      await cloud.waitFor()
      assert.match(await cloud.innerText(),/必要的对话历史/)
      await p.locator('#cloudCancel').tap()
      assert.equal(await p.locator('textarea').inputValue(),'补充指令')
      await button(label).tap()
      await p.locator('#cloudConfirm').tap()
    }
    await p.waitForFunction(()=>!document.querySelector('textarea').value)
    const sent=received.findLast(r=>r.op===op)
    assert(sent&&sent.text==='补充指令'&&!('selection' in sent))
    assert.equal(sent.thread,'new-cloud')
    assert.equal(sent.cloudConfirmed,true)
  }
  await button('停止').tap()
  await pick.waitFor()
  await pick.tap()
  await p.locator('#providerSelect').selectOption('local')
  await p.locator('#modelApply').tap()
  await p.locator('textarea').fill('本地模拟任务')
  await submit.tap()
  await button('排队发送').waitFor()
  const last=received.findLast(r=>r.op==='turn.start')
  assert(!('cloudConfirmed' in last))
  assert.deepEqual(last.selection,local)
  assert.equal(received.findLast(r=>r.op==='thread.history').thread,'new-local')
  await p.close()
  console.log('mobile model selection passed',width)
 }
 assert.deepEqual(external,[]);assert.deepEqual(errors,[])
 console.log('No external requests or page errors')
}finally{await browser.close();wss.close();server.close()}
