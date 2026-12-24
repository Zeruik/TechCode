import {test} from 'node:test'
import assert from 'node:assert/strict'
import {screenDecision,publicReadDecision,sensitiveControl} from '../src/operation-policy.mjs'
import {Computer} from '../src/desktop.mjs'

const scope={mode:'review',access:'auto',model:'test',provider:'local'}
const context={...scope,id:'turn',chatId:'chat',signal:new AbortController().signal,liveAccess:a=>a===scope.access}
const monitors=[{id:'a',primary:true,x:0,y:0,width:1200,height:800},{id:'b',primary:false,x:-1680,y:-120,width:1680,height:1050}]
const rows=Array.from({length:14},(_,i)=>({id:'w'+i,app:'Sample'+i,monitor:i%2?'b':'a',label:'PrivateTitle'+i,fitsScreen:true}))
const button={name:'下一页',role:'button',ref:1,enabled:true}
const confirm={name:'允许',role:'button',ref:2,enabled:true}
const check={name:'显示刻度',role:'checkbox',ref:3,enabled:true,checked:false}
async function ready(t,prompt,access='auto'){
  const calls=[],keys=new Map(),typed={...scope,access}
  const host=new Computer({register(k,fn){keys.set(k,fn);return true},unregister(k){keys.delete(k)}},()=>{},()=>{},()=>({
    async run(cmd){
      calls.push(cmd)
      if(cmd.op==='list')return rows
      if(cmd.op==='monitors')return monitors
      if(['allDisplays','arm'].includes(cmd.op))return true
      return {controls:[button,confirm,{...check,checked:cmd.op==='activate'&&cmd.ref===3}],foreground:true}
    },stop(){}
  }))
  t.after(()=>host.stop())
  await host.prepareDesktop(typed,()=>true)
  await host.bindDesktop(host.link,prompt,()=>true,true)
  host.attach(host.link,{id:'chat',turns:[{id:'turn'}]})
  const run=(args,ask=async(s,p,auto)=>assert.equal(auto,true),ctx={})=>host.control({...context,prompt,liveAccess:a=>a===access,...ctx},args,ask)
  return {calls,host,keys,run}
}
test('fourteen windows do not require the user to close six apps or preselect the first eight',async t=>{
  const {calls,host,run}=await ready(t,'分别核对左右两屏的报表')
  assert.equal(calls.at(-1).catalogue,true)
  assert.equal(host.link.windows.length,14)
  assert.equal(host.state().computerActive.target,0)
  for(const bad of [{op:'inspect'},{op:'see',window:0},{op:'inspect',window:15},{op:'activate',window:1,ref:1}]){
    await assert.rejects(run(bad))
  }
  assert.equal(calls.length,4)
  assert.doesNotMatch(await run({op:'inspect',window:13}),/PrivateTitle|Sample1 · 屏/)
  await assert.rejects(run({op:'activate',ref:1,window:14}))
  await run({op:'activate',ref:1})
  await run({op:'inspect',window:2})
  await run({op:'activate',ref:1})
  assert.deepEqual(calls.slice(4),[{op:'inspect',window:13},{op:'activate',ref:1},{op:'inspect',window:2},{op:'activate',ref:1}])
})
test('a host click grants the named action once without a second picker, even outside full access',async t=>{
  for(const access of ['ask','auto','assist','default','full']){
    const {host,run,calls}=await ready(t,'麻烦你先去主屏的Sample12，勾选显示刻度，然后去另一块屏幕的Sample1点击下一页',access)
    assert.deepEqual(host.link.windows.map(w=>w.id),['w12','w1'])
    await run({op:'inspect',window:1})
    await assert.rejects(run({op:'activate',ref:2}))
    await run({op:'activate',ref:3})
    await assert.rejects(run({op:'activate',ref:3}))
    await run({op:'inspect',window:2})
    await run({op:'activate',ref:1})
    assert.deepEqual(calls.filter(c=>c.op==='activate').map(c=>c.ref),[3,1])
    assert.equal(host.link.named.receipts[0].checked,true)
  }
})
test('queued actions lose authority on revocation, interruption, new instructions or mode changes',async t=>{
  for(const which of ['access','Esc','mode','insert','peer']){
    const {host,run,calls,keys}=await ready(t,'核对两个程序的状态')
    await run({op:'inspect',window:12})
    const ctx={liveAccess:()=>true}
    let current=true
    ctx.liveAccess=()=>current||which!=='access'
    ctx.hasInserts=()=>!current&&which==='insert'
    ctx.readOnly=()=>!current&&which==='mode'
    if(which==='peer'){
      host.link.windowPeer='device'
      host.phoneOffer=()=>current?'device':null
    }
    await assert.rejects(run({op:'activate',ref:1},async()=>{
      current=false
      if(which==='Esc')keys.get('Escape')()
    },ctx))
    assert.equal(calls.some(c=>c.op==='activate'),false)
  }
})
test('sharing a screen is not clipboard, document, account or publication permission',async t=>{
  const {run}=await ready(t,'核对两个应用')
  await run({op:'inspect',window:1})
  let asked=0
  await assert.rejects(run({op:'activate',ref:2},async(s,p,auto,q)=>{
    assert.equal(auto,false);assert.equal(q.computerAuto,false);asked++;throw Error('denied')
  },{allowFull:()=>true}))
  assert.equal(asked,1)
  const d={auto:true,all:true,scope,instruction:'核对两个应用'}
  for(const cmd of [{op:'shortcut',code:67},{op:'shortcut',code:83},{op:'type',text:'send'},{op:'click'},{op:'key',code:13}])
    assert.equal(screenDecision(context,d,cmd),'confirm')
  for(const access of ['plan','timer','worker','companion','phonePlan'])
    assert.equal(screenDecision({...context,[access]:true},d,{op:'inspect'}),'deny')
  for(const name of ['Delete','Ａｌｌｏｗ','同意','支\u200b付','登 录'.replace(' ',''),'提交订单'])assert.equal(sensitiveControl(name),true)
  assert.equal(screenDecision({...context,provider:'remote'},d,{op:'see'}),'confirm')
  assert.equal(screenDecision(context,{...d,all:false},{op:'inspect'}),'confirm')
})
test('public-page auto reads must match the exact user URL in a non-personal owned tab',()=>{
  const url='https://example.org/help', c={...context,prompt:'打开 '+url+'，查第一个链接。'}
  const input={ordinary:true,owner:'chat',op:'read',url}
  for(const op of ['new','open','read','scroll'])assert.equal(publicReadDecision(c,{...input,op}),true)
  for(const patch of [{op:'fill'},{op:'click'},{op:'back'},{url:url+'/1'},{ordinary:false},{owner:null},{personal:true},{manual:true}])
    assert.equal(publicReadDecision(c,{...input,...patch}),false)
  for(const patch of [{companion:true},{timer:true},{plan:true},{worker:true},{mode:'read'},{liveAccess:()=>false}])
    assert.equal(publicReadDecision({...c,...patch},input),false)
  for(const url of ['https://localhost/','http://example.org','https://foo.internal/','https://192.168.1.1','https://example.org/help?q=secret'])
    assert.equal(publicReadDecision({...c,prompt:url},{...input,url}),false)
})


import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {newOfficeGrant} from '../src/operation-policy.mjs'
import {execute} from '../src/actions.mjs'
import {wordParagraphs} from '../src/word-reader.mjs'
test('only one explicitly requested plain new Office result qualifies, never a mixed or conditional request',()=>{
  const c={...context,firstOfficeOutput:true,prompt:'帮我做个PPT',allowWrite:()=>true}
  assert.equal(newOfficeGrant(c,'会务.pptx'),'auto')
  assert.equal(newOfficeGrant({...c,prompt:'请帮我创建表格，格式 Excel'},'会务.xlsx'),'auto')
  for(const name of ['D:/x.pptx','子目录/样本.pptx','../会务.pptx','会务.docx','会务.xlsx','CON.pptx','样本.docx.pptx'])
    assert.equal(newOfficeGrant(c,name),undefined)
  for(const patch of [{firstOfficeOutput:false},{timer:true},{goal:{}},{plan:true},{worker:true},{companion:true},{phonePlan:true},{mode:'read'},{liveAccess:()=>false},{allowWrite:()=>false},{hasInserts:()=>true}])
    assert.equal(newOfficeGrant({...c,...patch},'会务.pptx'),undefined)
  for(const prompt of ['我想看看 PPT 的例子','先不要做PPT','怎么做PPT','生成一个PPT，确认后再保存','生成PPT，仅写大纲','先给我PPT','制作PPT和Word','创建PPT，取名其它.pptx','制作PPT，文件名为ab.pptx','汇总成 PPT 并上传'])
    assert.equal(newOfficeGrant({...c,prompt},'b.pptx'),undefined,prompt)
})
test('automatic work delivers a readable Word file, but permission changes still win before the first write',async t=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'ordinary-office-'))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}))
  const prompt='帮我新建一个 Word，文件名为会议纪要.docx'
  const name='会议纪要.docx',file=path.join(project,name)
  const call={name:'CreateOffice',input:{file_path:name,paragraphs:['# 复核','收齐三份材料。']}}
  const log=[]
  let active=true
  const c={...context,project,prompt,firstOfficeOutput:true,allowWrite:()=>true,announce(){},
    auto:(patch,assisted)=>{log.push(assisted);active=false},liveAccess:k=>k==='auto'&&active,
    confirm:()=>{throw Error('unexpected confirmation')}}
  await assert.rejects(execute(c,call),/此模式不允许/)
  assert(!fs.existsSync(file))
  await execute({...c,liveAccess:k=>k==='assist',allowAssist:()=>!!log.length},call)
  assert.deepEqual(wordParagraphs(file),['复核','收齐三份材料。'])
  assert.deepEqual(log,[false,true])
  await assert.rejects(execute(c,call),/已存在/)
})
test('an automatic text patch is stopped on live access loss even after the write intent is recorded',async t=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'ordinary-write-'))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}))
  let active=true
  const c={...context,project,allowWrite:()=>active,announce(){},auto(){},prepareWrite(){active=false}}
  await assert.rejects(execute(c,{name:'Write',input:{file_path:'batch.md',content:'不会写入'}}),/授权已改变/)
  assert(!fs.existsSync(path.join(project,'batch.md')))
})


import {uncertainEffect} from '../src/run-state.mjs'
test('a pre-dispatch host refusal settles only its own call while lost readback is still unknown after a tool error',async t=>{
  for(const uncertain of [false,true]){
    const {host,run,calls}=await ready(t,'主屏的Sample12点击下一页')
    await run({op:'inspect',window:1})
    const events=[]
    host.link.helper.run=async cmd=>{
      assert.equal(cmd.op,'activate')
      return uncertain?{blocked:'no readback',uncertain:true}:{blocked:'not delivered',notSubmitted:true,revoked:true}
    }
    const c={...context,computer:host,desktopCallId:'receipt-A',emit:e=>events.push(e),announce(){},auto(){}}
    await assert.rejects(execute(c,{name:'Computer',input:{op:'activate',ref:1}}))
    assert.equal(events.length,1)
    assert.equal(events[0].callId,'receipt-A')
    const i={kind:'tool',tool:'Computer',done:true,failed:true}
    if(uncertain){
      assert.equal(events[0].type,'desktopUncertain')
      i.unconfirmed=true
      assert(host.link.unknown)
      await assert.rejects(run({op:'activate',ref:1}),/确认/)
    }else{
      assert.equal(events[0].type,'toolResult')
      assert.equal(events[0].failed,true)
      assert.equal(events[0].text,'not delivered')
      assert.equal(host.link,null)
    }
    assert.equal(uncertainEffect({items:[i]}),uncertain)
    assert.equal(uncertainEffect({items:[i,{...i,done:false}]}),true)
    assert.equal(calls.filter(x=>x.op==='inspect').length,1)
  }
})
