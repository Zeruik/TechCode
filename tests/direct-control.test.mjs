import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Computer,stopKey} from '../src/desktop.mjs'
import {runAgent} from '../src/framework.mjs'
import {screenIntent} from '../src/screen-intent.mjs'
import {namedButtons} from '../src/window-request.mjs'

// Only the native window boundary and local inference endpoint are fixtures.
// Exercise the actual framework, tool checks, approval path and lease lifecycle.
async function fixture(t,{guide=false,multi=false,auto=false,initial=false,snapshot,named,steps,sequence}={}){
  const requests=[],ops=[],events=[],approvals=[],keys=new Map(),arms=[]
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'tc-direct-'))
  t.after(()=>fs.rmdirSync(project))
  const model='local/fixture'
  const server=createServer((req,res)=>{
    req.resume()
    requests.push(req.url)
    res.setHeader('content-type','application/json')
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:model,max_model_len:64000}]}))
    if(req.url==='/v1/chat/completions'&&steps){
      const args=steps.shift()
      const message={content:'两边都完成了。'}
      if(args)message.tool_calls=[{id:'call-'+steps.length,type:'function',function:{name:'Computer',arguments:JSON.stringify(args)}}]
      return res.end(JSON.stringify({choices:[{message,finish_reason:args?'tool_calls':'stop'}]}))
    }
    if(req.url==='/v1/chat/completions')return res.end(JSON.stringify({
      choices:[{message:{content:'普通模型路径'},finish_reason:'stop'}]}))
    res.writeHead(404);res.end()
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();server.closeAllConnections()})
  let ref=0,checked=initial
  const helper={stop(){},async run(cmd){
    if(cmd.op==='list'&&sequence)return [{id:'a',label:'甲面板',app:'DemoA'},{id:'b',label:'乙面板',app:'DemoB'}]
    if(cmd.op==='list')return ['a','b'].map(id=>({id,app:'Demo',label:'Sample'}))
    if(cmd.op==='arm'){arms.push(cmd);return true}
    ops.push(cmd)
    if(cmd.op==='indicate')return {indicated:true}
    if(cmd.op==='activate')checked=!checked
    const controls=[
      {role:'button',name:'继续',enabled:true,ref:++ref},
      {role:'checkbox',name:'同步',enabled:true,checked,ref:++ref}
    ]
    return {foreground:true,controls,...snapshot?.(cmd,controls)}
  }}
  const computer=new Computer({register:(k,fn)=>{keys.set(k,fn);return true},unregister:k=>keys.delete(k)},
    ()=>{},()=>{},()=>helper)
  t.after(()=>computer.stop())
  const scope={project,chat:null,provider:'local',model,mode:'review',access:'full'}
  await computer.list()
  await computer.select({id:'a',guide,ids:sequence||(multi?['a','b']:['a']),auto,named},scope,()=>true,false)
  computer.attach(computer.verify(computer.state().computerActive.token,scope),{id:'chat',turns:[{id:'turn'}]})
  const run=(prompt,options={})=>runAgent({
    ...scope,prompt,computer,controller:new AbortController(),chatId:'chat',id:'turn',
    localService:{kind:'compatible',url:'http://127.0.0.1:'+server.address().port+'/v1',model},
    window:{size:64000},emit:e=>events.push(e),allowFull:()=>true,
    ask:async q=>{approvals.push(q);return true},...options
  })
  return {run,requests,ops,events,approvals,keys,computer,arms,stop:()=>keys.get(stopKey)(),
    text:()=>events.filter(e=>e.type==='text').map(e=>e.delta).join('')}
}

test('guide mode can locate but never activate even the explicit shortcut',async t=>{
  const f=await fixture(t,{guide:true})
  assert.equal(f.keys.has('Escape'),false)
  assert.ok(f.keys.has(stopKey))
  assert.equal(f.computer.state().computerActive.guide,true)
  await f.run('点击「继续」')
  assert.deepEqual(f.ops.map(c=>c.op),['inspect','indicate'])
  assert.equal(f.ops[1].ref,1)
  assert.equal(f.approvals.length,1)
  assert.equal(f.requests.length,0)
  assert.match(f.text(),/由你点击/)
})

test('ambiguous or unconfirmed native highlights are not reported as actions',async t=>{
  const f=await fixture(t,{guide:true,snapshot:(_,controls)=>({controls:[...controls,{...controls[0],ref:200}]})})
  await assert.rejects(f.run('指一下「继续」'),/无法唯一/)
  assert.deepEqual(f.ops.map(c=>c.op),['inspect'])
  assert(!f.text())
})

test('single explicit click stays on device and uses the actual reference and both approvals',async t=>{
  const f=await fixture(t)
  await f.run('请点击「继续」！')
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.ops,[{op:'inspect'},{op:'activate',ref:1}])
  assert.deepEqual(f.approvals.map(q=>q.tool),['Computer','Computer'])
  assert.deepEqual(f.events.filter(e=>e.type==='toolResult').map(e=>e.callId),f.approvals.map(q=>q.callId))
  assert(!f.events.some(e=>e.type==='usage'))
  assert.match(f.text(),/发送一次点击/)
})

test('check and uncheck verify the new state, never toggle an already satisfied checkbox',async t=>{
  const f=await fixture(t,{auto:true})
  await f.run('勾选“同步”。')
  await f.run('check "同步"')
  await f.run('取消勾选「同步」')
  await f.run('uncheck "同步".')
  assert.deepEqual(f.ops.map(c=>c.op),['inspect','activate','inspect','inspect','activate','inspect'])
  assert.deepEqual(f.ops.filter(c=>c.ref).map(c=>c.ref),[2,8])
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.approvals,[])
  assert.equal(f.events.filter(e=>e.type==='automatic').length,6)
  assert.equal((f.text().match(/无需点击/g)||[]).length,2)
  assert.match(f.text(),/已勾选.*未勾选/)
})

test('ambiguous, incomplete, disabled or unavailable snapshots never dispatch or fall back to a model',async t=>{
  for(const [reason,change] of [
    ['duplicate',([a])=>({controls:[a,{...a,ref:3}]})],
    ['truncated',()=>({truncated:true})],
    ['filtered',([a])=>({controls:[a,{...a,role:'unknown',ref:3}]})],
    ['disabled',([a])=>({controls:[{...a,enabled:false}]})],
    ['occluded',([a])=>({controls:[{...a,actionable:false}]})]
  ]){
    const f=await fixture(t,{snapshot:(_,controls)=>change(controls)})
    await assert.rejects(f.run('点击「继续」'),/未点击/,reason)
    assert.deepEqual(f.ops,[{op:'inspect'}],reason)
    assert.equal(f.approvals.length,1,reason)
    assert.deepEqual(f.requests,[],reason)
  }
})

test('a failed or missing checkbox readback is not retried and cannot claim success',async t=>{
  for(const missing of [true,false]){
    const f=await fixture(t,{snapshot:(cmd,[a,b])=>cmd.op==='activate'?
      {controls:missing?[a]:[{...b,checked:false}]}:{}})
    await assert.rejects(f.run('勾选「同步」'),/请核对/)
    assert.deepEqual(f.ops.map(c=>c.op),['inspect','activate'])
    assert.deepEqual(f.requests,[])
    assert.equal(f.text(),'')
  }
})

test('a missing initial state or stale reference never triggers a guess or a second click',async t=>{
  const unknown=await fixture(t,{snapshot:(_,[,b])=>({controls:[{...b,checked:undefined}]})})
  await assert.rejects(unknown.run('勾选「同步」'),/无法确认/)
  assert.deepEqual(unknown.ops,[{op:'inspect'}])
  assert.deepEqual(unknown.requests,[])
  const stale=await fixture(t,{snapshot:cmd=>cmd.op==='activate'?{blocked:'窗口已变化，未发送输入。'}:{}})
  await assert.rejects(stale.run('click "继续"'),/未发送输入/)
  assert.deepEqual(stale.ops,[{op:'inspect'},{op:'activate',ref:1}])
  assert.deepEqual(stale.requests,[])
  assert.equal(stale.text(),'')
  assert.equal(stale.events.filter(e=>e.type==='toolResult'&&e.failed).length,1)
})

test('stop, refusal, new instructions and read-only changes during activation approval invalidate that input',async t=>{
  for(const revoke of ['stop','reject','readonly','insert']){
    const f=await fixture(t)
    let asked=0,readOnly=false,inserted=false
    await assert.rejects(f.run('点击「继续」',{readOnly:()=>readOnly,hasInserts:()=>inserted,ask:async()=>{
      if(++asked===1)return true
      if(revoke==='stop')f.stop()
      if(revoke==='readonly')readOnly=true
      if(revoke==='insert')inserted=true
      return revoke!=='reject'
    }}),revoke==='insert'?/已收到新指令/:undefined,revoke)
    assert.equal(asked,2)
    assert.deepEqual(f.ops,[{op:'inspect'}])
    assert.deepEqual(f.requests,[])
    assert.equal(f.text(),'')
  }
})

test('revoking full access after automatic approval prevents dispatch without a fallback request',async t=>{
  const f=await fixture(t,{auto:true})
  let full=true,n=0
  await assert.rejects(f.run('点击「继续」',{allowFull:()=>full,emit:e=>{
    if(e.type==='automatic'&&++n===2)full=false
  }}))
  assert.equal(n,2)
  assert.deepEqual(f.ops,[{op:'inspect'}])
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.approvals,[])
})

test('multiple connected windows, complex instructions and contextual commands take the normal model path',async t=>{
  const multi=await fixture(t,{multi:true})
  await multi.run('点击「继续」')
  assert.equal(multi.text(),'普通模型路径')
  assert.deepEqual(multi.ops,[])
  const f=await fixture(t)
  for(const [prompt,extra] of [
    ['请点击「继续」，然后勾选「同步」'],['如果条件满足，点击「继续」'],['不要点击「继续」'],
    ['点击「继续」',{retryNotes:'上次结果未知'}],['点击「继续」',{files:['notes.md']}],
    ['请解释这条指令',{memory:'点击「继续」'}]
  ])await f.run(prompt,extra)
  assert.equal(f.requests.filter(x=>x==='/v1/chat/completions').length,6)
  assert.deepEqual(f.ops,[])
  assert.deepEqual(f.approvals,[])
})

const twoWindows='帮我找到甲窗口，点一下继续，再切到乙窗口，点一下继续。'
const buttonCalls=()=>[{op:'inspect',window:1},{op:'activate',ref:1},{op:'inspect',window:2},{op:'activate',ref:5}]
const namedPair=()=>({buttons:['继续','继续'],prompt:twoWindows})
function bindPrompt(prompt='先去主屏的甲面板点击继续，然后去副屏的乙面板点继续'){
  const request=screenIntent(prompt)
  return {prompt,request,buttons:namedButtons(request)}
}
test('complete host bindings use fresh references, no inference, and both readbacks in order',async t=>{
  const named=bindPrompt()
  const f=await fixture(t,{multi:true,auto:true,named})
  await f.run(named.prompt)
  assert.deepEqual(f.ops.map(o=>[o.op,o.window??o.ref]),[['inspect',1],['activate',1],['inspect',2],['activate',5]])
  assert.deepEqual(named.receipts.map(r=>r.target),[1,2])
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.approvals,[])
  assert.match(f.text(),/窗口 1[\s\S]+窗口 2/u)
})
test('a changed target in the second window stops without losing or replaying the first receipt',async t=>{
  const named=bindPrompt()
  const f=await fixture(t,{multi:true,auto:true,named,snapshot(cmd,rows){
    if(cmd.window===2)rows.push({...rows[0],ref:50})
  }})
  await assert.rejects(f.run(named.prompt),/1 \/ 2.*唯一/)
  assert.deepEqual(f.ops.map(o=>o.op),['inspect','activate','inspect'])
  assert.equal(named.receipts.length,1)
  assert.equal(f.requests.length,0)
  assert.match(f.text(),/窗口 1/)
})
test('an uncertain first action is never followed by another dispatch or inference',async t=>{
  const named=bindPrompt()
  const f=await fixture(t,{multi:true,auto:true,named,snapshot(cmd){
    if(cmd.op==='activate')return {blocked:'没有可读回执',uncertain:true}
  }})
  await assert.rejects(f.run(named.prompt))
  assert.deepEqual(f.ops.map(o=>o.op),['inspect','activate'])
  assert.equal(f.requests.length,0)
  assert.equal(named.receipts?.length||0,0)
})
test('no claimed success before both named clicks, and an unconfirmed activation cannot advance to window two',async t=>{
  for(const step of ['none','blocked','missing']){
    const steps=step==='none'?[]:buttonCalls()
    const f=await fixture(t,{multi:true,auto:true,named:namedPair(),steps,
      snapshot:cmd=>cmd.op!=='activate'?{}:step==='blocked'?{blocked:'按钮被遮挡。'}:{controls:null}})
    await assert.rejects(f.run(twoWindows),/回执/)
    assert.equal(f.text(),'')
    assert.deepEqual(f.ops.map(c=>c.op),step==='none'?[]:['inspect','activate'])
  }
})
test('named task finishes on the second actual readback and never forwards an unchecked model claim',async t=>{
  const steps=buttonCalls()
  const f=await fixture(t,{multi:true,auto:true,named:namedPair(),steps})
  await f.run(twoWindows)
  assert.equal(steps.length,0)
  assert.equal(f.ops.filter(c=>c.op==='activate').length,2)
  assert.doesNotMatch(f.text(),/两边都完成|已核对显示结果/)
  assert.match(f.text(),/窗口 1.*已发送点击/s)
  assert.match(f.text(),/窗口 2.*已发送点击/s)
  assert.ok(!f.events.filter(e=>e.type==='toolResult').some(e=>e.text?.includes('同步')))
})


test('a premature local completion after a readback can continue without replaying the first click',async t=>{
  const steps=buttonCalls()
  steps.splice(2,0,null)
  const f=await fixture(t,{multi:true,auto:true,named:namedPair(),steps})
  await f.run(twoWindows)
  assert.deepEqual(f.ops.map(c=>c.op),['inspect','activate','inspect','activate'])
  assert.doesNotMatch(f.text(),/两边都完成/)
  assert.match(f.text(),/窗口 2.*已发送点击/s)
})

test('a second premature completion stops with the real count and no more clicks',async t=>{
  const steps=buttonCalls()
  steps.splice(2,0,null,null)
  const f=await fixture(t,{multi:true,auto:true,named:namedPair(),steps})
  await assert.rejects(f.run(twoWindows),/已收到 1 \/ 2/)
  assert.deepEqual(f.ops.map(c=>c.op),['inspect','activate'])
  assert.equal(steps.length,2)
  assert.equal(f.text(),'')
})

test('a failed second inspection never prompts another attempt after a good first click',async t=>{
  const steps=[...buttonCalls().slice(0,2),{op:'inspect',window:99},null,...buttonCalls().slice(2)]
  const f=await fixture(t,{multi:true,auto:true,named:namedPair(),steps})
  await assert.rejects(f.run(twoWindows),/回执|窗口/)
  assert.equal(f.ops.filter(c=>c.op==='activate').length,1)
  assert.ok(steps.length>=2)
})

test('named checkbox requests are state-specific across both windows, even if the first state already matches',async t=>{
  const prompt='帮我找到示例甲，勾选同步，再切到示例乙，取消勾选同步。'
  for(const initial of [false,true]){
    const steps=[{op:'inspect',window:1},...initial?[]:[{op:'activate',ref:2}],{op:'inspect',window:2},{op:'activate',ref:initial?4:6}]
    const f=await fixture(t,{initial,multi:true,auto:true,named:{prompt,buttons:['同步','同步']},steps})
    await f.run(prompt)
    assert.equal(f.ops.filter(c=>c.op==='activate').length,initial?1:2)
    assert.match(f.text(),/已勾选.*未勾选/s)
    assert.equal(f.text().includes('无需点击'),initial)
  }
})
test('a checkbox result without proof never advances to another named window',async t=>{
  const prompt='在示例应用，勾选同步。'
  const f=await fixture(t,{auto:true,named:{prompt,buttons:['同步']},steps:[{op:'inspect'},{op:'activate',ref:2},{op:'activate',ref:4}],
    snapshot:(cmd,controls)=>cmd.op==='activate'?{controls:controls.map(c=>({...c,checked:false}))}:undefined})
  await assert.rejects(f.run(prompt),/未确认/)
  assert.equal(f.ops.filter(c=>c.op==='activate').length,1)
  assert.equal(f.text(),'')
})

test('lost input readback stops the model loop even for unknown wording and disabled style hints',async t=>{
  for(const mode of ['wording','missing','transport']){
    const f=await fixture(t,{multi:true,auto:true,steps:buttonCalls(),snapshot:cmd=>{
      if(cmd.op!=='activate')return {}
      if(mode==='transport')throw Error('transport lost')
      return mode==='missing'?{controls:null}:{blocked:'操作已发送，暂时无法读回结果。请核对目标，不要重复点击。',uncertain:true}
    }})
    await assert.rejects(f.run('帮我完成窗口里的两步检查',{deliveryStyle:null}),/未确认|暂时无法读回/)
    assert.equal(f.text(),'')
    assert.equal(f.requests.filter(x=>x==='/v1/chat/completions').length,2)
    assert.equal(f.events.filter(e=>e.type==='desktopUncertain').length,1)
    assert.deepEqual(f.ops.map(c=>c.op),['inspect','activate'])
  }
})

test('ordinary desktop steps report the final answer once after both windows return',async t=>{
  const f=await fixture(t,{multi:true,auto:true,steps:buttonCalls()})
  await f.run('帮我完成窗口里的两步检查',{deliveryStyle:null})
  assert.deepEqual(f.ops.map(c=>c.op),['inspect','activate','inspect','activate'])
  assert.equal(f.text(),'两边都完成了。')
  const lastCall=f.events.findLastIndex(e=>e.type==='toolResult')
  assert.ok(lastCall>=0&&f.events.findIndex(e=>e.type==='text')>lastCall)
})

test('return to a previous window gets a fresh control, exactly one native grant per app, and separate receipts',async t=>{
  const named=bindPrompt('在甲面板点展开，再去乙面板点展开，最后回到甲面板点收起')
  const sequence=['a','b','a']
  const f=await fixture(t,{auto:true,named,sequence,snapshot(cmd,rows){
    return {controls:rows.map((row,i)=>({...row,role:'button',name:i?'收起':'展开'}))}
  }})
  assert.deepEqual(f.arms[0].others,['b'])
  assert.equal(f.computer.state().computerActive.count,2)
  await f.run(named.prompt)
  assert.deepEqual(f.ops.map(o=>[o.op,o.window??o.ref]),[['inspect',1],['activate',1],['inspect',2],['activate',5],['inspect',1],['activate',10]])
  assert.deepEqual(named.receipts.map(r=>[r.target,r.slot,r.app]),[[1,1,'DemoA'],[2,2,'DemoB'],[3,1,'DemoA']])
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.approvals,[])
})
test('implicit second control re-inspects the same window and refuses a changed or missing button',async t=>{
  const named=bindPrompt('在甲面板点展开，然后点收起')
  let first=true
  const f=await fixture(t,{auto:true,named,sequence:['a','a'],snapshot(cmd,rows){
    if(cmd.op==='activate')first=false
    return {controls:rows.map((row,i)=>({...row,role:'button',name:i?first?'收起':'已隐藏':'展开'}))}
  }})
  await assert.rejects(f.run(named.prompt),/1 \/ 2.*唯一/)
  assert.deepEqual(f.ops.map(o=>[o.op,o.window??o.ref]),[['inspect',1],['activate',1],['inspect',1]])
  assert.equal(named.receipts.length,1)
  assert.equal(f.requests.length,0)
})
test('duplicate targets cannot forge an extra click, swap the app or drop a missing action',async t=>{
  for(const [prompt,sequence] of [['在甲面板点展开，再点展开',['a','a']],['在甲面板点展开，再去乙面板点收起',['a','a']]]){
    await assert.rejects(fixture(t,{auto:true,named:bindPrompt(prompt),sequence}))
  }
})

test('named local controls need neither a configured model nor a free inference slot',async t=>{
  const named=bindPrompt('在甲面板点继续，再去乙面板点继续')
  const f=await fixture(t,{named,auto:true,sequence:['a','b']})
  await f.run(named.prompt,{localControl:true,liveAccess:x=>x==='full',localService:null,
    slots:{acquire(){assert.fail('must not reserve a model')}},request(){assert.fail('must not call the model')}})
  assert.deepEqual(f.ops.map(o=>o.op),['inspect','activate','inspect','activate'])
  assert.equal(named.receipts.length,2)
  assert.deepEqual(f.approvals,[])
  assert.deepEqual(f.requests,[])
})
test('a local shortcut cannot become model-assisted, change targets or continue after revocation',async t=>{
  const named=bindPrompt('在甲面板点继续，再去乙面板点继续')
  let permitted=true
  const f=await fixture(t,{named,auto:true,sequence:['a','b'],snapshot(cmd){
    if(cmd.op==='inspect')permitted=false
  }})
  const scope={localControl:true,liveAccess:()=>permitted}
  for(const change of [{liveAccess:()=>false},{access:'ask'},{editor:{name:'other'}},{timer:'t'},{companion:true},{files:['x']},{computer:null},{chatOnly:true}]){
    await assert.rejects(f.run(named.prompt,{...scope,...change}),/窗口步骤/)
  }
  await assert.rejects(f.run('在甲面板点继续，再去乙面板点退出',scope),/窗口步骤/)
  assert.equal(f.ops.length,0)
  await assert.rejects(f.run(named.prompt,scope))
  assert.deepEqual(f.ops.map(o=>o.op),['inspect'])
  assert.equal(f.requests.length,0)
  assert.equal(f.approvals.length,0)
})
