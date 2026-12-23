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
    const {calls,bind}=await ready(t,()=>bad)
    await assert.rejects(bind,/唯一/)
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
