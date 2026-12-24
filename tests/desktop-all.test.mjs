import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Computer} from '../src/desktop.mjs'

const scope={mode:'review',access:'auto',model:'sample',provider:'local'}
const prompt='帮我找到兰花计数器，点一下增加，再切到雪松面板，点一下签到。'
const rows=['雪松面板','兰花计数器'].map((label,i)=>({label,app:label,id:'w'+i,monitor:'m'+i,fitsScreen:true}))
async function ready(t,fresh=()=>rows){
  const keys=new Map(),calls=[]
  const computer=new Computer({
    register(k,stop){keys.set(k,stop);return true},
    unregister(k){keys.delete(k)}
  },()=>{},()=>{},()=>({
    async run(cmd){
      calls.push(cmd)
      switch(cmd.op){
        case 'list':return calls.length===1?[]:fresh()
        case 'monitors':return [{id:'m1'},{id:'m0'}]
        case 'allDisplays':case 'arm':return true
        default:throw Error(cmd.op)
      }
    },stop(){}
  }))
  t.after(()=>computer.stop())
  await computer.list()
  await computer.monitors()
  await computer.standby(scope,()=>true)
  const d=computer.link
  return {computer,calls,keys,d,bind:()=>computer.bindDesktop(d,prompt,()=>true,true)}
}
test('one click marks both displays but waits for a fresh command before binding windows',async t=>{
  const {calls,keys,computer,d,bind}=await ready(t)
  assert.equal(computer.state().computerActive.displays,2)
  assert.deepEqual(calls.map(c=>c.op),['list','monitors','allDisplays'])
  const token=d.token
  await bind()
  assert.equal(token,d.token)
  assert.equal(d.vision,false)
  assert.deepEqual(d.named.buttons,['增加','签到'])
  assert.deepEqual(d.windows.map(w=>w.id),['w1','w0'])
  assert.throws(()=>computer.verify(token,{...scope,model:'other'},false))
  await assert.rejects(bind)
  keys.get('Escape')()
  assert.equal(keys.size,0)
  assert.equal(computer.link,null)
})
test('duplicate names and cross-boundary windows never pick the first result',async t=>{
  for(const bad of [[...rows,{...rows[1],id:'w2'}],[rows[0],{...rows[1],fitsScreen:false}]]){
    const {calls,bind,computer,keys}=await ready(t,()=>bad)
    await assert.rejects(bind,/唯一/)
    assert.equal(computer.link,null)
    assert.equal(keys.size,0)
    assert.ok(!calls.some(c=>c.op==='arm'))
  }
})
test('Escape wins against a late window list, including concurrent resubmission',async t=>{
  const {promise,resolve}=Promise.withResolvers()
  const {computer,keys,calls,bind}=await ready(t,()=>promise)
  const pending=bind()
  await assert.rejects(bind)
  keys.get('Escape')()
  resolve(rows)
  await assert.rejects(pending)
  assert.equal(computer.link,null)
  assert.ok(!calls.some(c=>c.op==='arm'))
})
test('multi-screen indicators do not turn dictation or inspection into a button-only grant',async t=>{
  const {computer,d,calls}=await ready(t,()=>[...rows,{...rows[0],app:'NVIDIA Overlay',id:'overlay'}])
  await computer.bindDesktop(d,'请根据两个应用的内容对比状态',()=>true,true)
  assert.deepEqual(d.windows.map(w=>w.id),['w0','w1'])
  assert.equal(d.vision,true)
  assert.equal(calls.at(-1).named,undefined)
  assert.equal(calls.at(-1).monitor,undefined)
})


test('a local overview keeps two copies of the same app on separate screens and never arms an input target',async t=>{
  const fixture=rows.map(w=>({...w,label:'PRIVATE-TITLE',app:'Sample'}))
  const {computer,d,calls}=await ready(t,()=>fixture)
  const text='说说我两个屏幕分别开了什么程序？只读，不要点击。'
  await computer.bindDesktop(d,text,()=>true,true)
  assert.deepEqual(calls.map(c=>c.op),['list','monitors','allDisplays','list'])
  assert.equal(d.vision,false)
  assert.deepEqual(d.windows,[])
  assert.equal(d.rows,undefined)
  assert.doesNotMatch(JSON.stringify(d.inventory),/PRIVATE-TITLE/)
  computer.attach(d,{id:'chat',turns:[{id:'turn'}]})
  const ctx={...scope,id:'turn',chatId:'chat',signal:new AbortController().signal,prompt:text}
  const report=computer.inventory(ctx)
  assert.match(report,/屏幕 1[^\n]*Sample/)
  assert.match(report,/屏幕 2[^\n]*Sample/)
  assert.throws(()=>computer.inventory({...ctx,prompt:'点击按钮'}))
  assert.throws(()=>computer.inventory({...ctx,model:'different'}))
  assert.throws(()=>computer.inventory({...ctx,worker:true}))
  for(const op of ['see','inspect','activate','move','click','type'])
    await assert.rejects(computer.control(ctx,{op},async()=>assert.fail('overview is not an input grant')))
  computer.stop()
  assert.throws(()=>computer.inventory(ctx))
})

test('overview with zero or many visible windows does not take an arbitrary first eight',async t=>{
  for(const n of [0,12]){
    const {computer,d,calls}=await ready(t,()=>Array.from({length:n},(_,i)=>({...rows[0],id:'i'+i,app:'Sample'})))
    await computer.bindDesktop(d,'我屏幕有啥，给我说说。',()=>true,true)
    assert(!calls.some(c=>c.op==='arm'))
    assert.match(d.inventory.text,n?/Sample × 12/:/未发现/)
    assert.equal(d.windows.length,0)
  }
})


test('instant mode enumerates titles only once, after the instruction, while the picker still has its own refresh path',async t=>{
  const calls=[]
  const host=new Computer({register:()=>true,unregister(){}},()=>{},()=>{},()=>({
    async run({op}){
      calls.push(op)
      return op==='monitors'?[{id:'m1'},{id:'m0'}]:op==='list'?rows:true
    },stop(){}
  }))
  t.after(()=>host.stop())
  await host.prepareDesktop(scope,()=>true)
  assert.deepEqual(calls,['monitors','allDisplays'])
  assert.equal(host.link.rows,undefined)
  await host.bindDesktop(host.link,prompt,()=>true,false)
  assert.deepEqual(calls,['monitors','allDisplays','list','arm'])
})
test('instant mode rejects elevated sessions, empty screens and a cancelled preparation without a window read',async()=>{
  for(const result of [{blocked:'elevated'},[],[{id:'m0'}]]){
    const calls=[]
    let alive=true
    const host=new Computer({register(){throw Error('late')}},()=>{},()=>{},()=>({
      async run({op}){calls.push(op);alive=false;return result},stop(){}
    }))
    await assert.rejects(host.prepareDesktop(scope,()=>alive),result.blocked?{code:'ELEVATED_DESKTOP'}:/本轮/)
    assert.deepEqual(calls,['monitors'])
    assert.equal(host.link,null)
  }
})


test('a request for directions without an app name cannot gain input via the catalogue',async t=>{
  for(const text of ['只给我指一下在哪里，别点','哪个应用有增加按钮？请不要替我操作','只看一眼当前界面','Find the counter, do not click']){
    const {computer,calls,d}=await ready(t)
    await computer.bindDesktop(d,text,()=>true,true)
    assert.equal(calls.at(-1).catalogue,true)
    assert.equal(calls.at(-1).guide,true)
    assert.equal(d.vision,false)
    assert.equal(d.guide,true)
    assert.equal(d.named,undefined)
    computer.stop()
  }
})
