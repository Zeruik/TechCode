// Run after node tools/build.mjs. Only synthetic history, no tool dispatch.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {createRun,advanceRun} from '../src/run-state.mjs'

fs.mkdirSync('qa',{recursive:true})
const root=fs.mkdtempSync(path.resolve('qa/receipt-view-'))
const project=path.join(root,'Project')
fs.mkdirSync(project)
const store=new Store(path.join(root,'TechCode'),project)
store.select('local','test-model')
store.change({autoModels:false,autoTitles:false})
const chat=store.begin('Synthetic receipt checks',[])
const seed=chat.turns[0]
const variants=['verified','changed','unlinked','unknown','invalid','ambiguous','mixed']
chat.turns=variants.map((name,index)=>{
  const t={...seed,id:'fixture'+index,prompt:name,status:'done',end:seed.at+50,requests:1}
  createRun(t)
  for(const [event,reason] of [['start','request'],['verify','result'],['pass','verified']])
    assert(advanceRun(t,event,reason,seed.at+10+t.execution.events.length))
  const item={kind:'tool',id:'call',tool:'Write',summary:'sample.txt',done:name!=='unknown',end:t.end}
  const proof={callId:name==='unlinked'?'other':'call',file:item.summary,sha256:'a'.repeat(64),bytes:123,verified:name!=='changed'}
  t.items=[item,{kind:'text',content:'Synthetic response'}]
  t.artifacts=[proof]
  if(name==='invalid')t.execution.events[1].seq=77
  if(name==='ambiguous')t.artifacts.push({...proof,verified:false})
  if(name==='mixed'){
    t.items.splice(1,0,{...item,id:'second',tool:'Edit',summary:'second.txt'},{...item,id:'third',summary:'third.txt'})
    t.artifacts.push({...proof,callId:'second',file:'second.txt',verified:false,sha256:'b'.repeat(64)},
      {...proof,callId:'third',file:'third.txt',verified:undefined,sha256:'c'.repeat(64)})
  }
  return t
})
store.save(chat)
const app=await _electron.launch({args:[path.resolve('build/app'),'--start-hidden','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
  env:{...process.env,USERPROFILE:root,HOME:root,APPDATA:root,LOCALAPPDATA:root,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
try{
  const w=await app.firstWindow()
  w.setDefaultTimeout(6000)
  const errors=[]
  w.on('pageerror',e=>errors.push(e.message))
  await (await app.browserWindow(w)).evaluate(win=>{if(win.isVisible())throw Error('Expected hidden window');win.webContents.setBackgroundThrottling(false)})
  for(const name of variants){
    const a=w.locator('article').filter({has:w.getByText(name,{exact:true})})
    const r=a.locator('.executionReceipt')
    await r.locator(':scope > summary').click()
    const m=a.locator('.workMap')
    await m.locator('summary').click()
    const summary=(await r.locator(':scope > div > span').allInnerTexts()).join('|')
    const labels=await m.locator('li span:last-child').allInnerTexts()
    console.log(name,labels,summary.replace(/a{64}/g,'[hash]'))
    if(name==='mixed'){
      assert.deepEqual(labels,['✓ 已验证','× 核验未通过','收到回执'])
      assert.match(summary,/收到回执 3 \/ 3 · 已验证 1 · 核验未通过 1/)
      assert.match(summary,/核验未通过 · second.txt\|待核实 · third.txt/)
      assert.doesNotMatch(summary,/[bc]{64}/)
      assert.match(await m.locator('.mapFoot').innerText(),/已验证 1/)
    }else if(name==='invalid'){
      assert.doesNotMatch(await m.innerText(),/已验证|核验未通过/)
      assert.equal(labels.length,0)
      assert.match(summary,/结果待核对/)
      assert.doesNotMatch(summary,/已验证|sample.txt|收到回执/)
    }else{
      const label=({verified:'已验证',changed:'核验未通过',unknown:'待核实'})[name]||'收到回执'
      assert.equal(labels.length,1)
      assert.ok(labels[0].endsWith(label))
      const count=name==='verified'?1:0
      assert.ok((await m.locator('.mapFoot').innerText()).includes('已验证 '+count))
      assert.ok(summary.includes('收到回执 '+(name==='unknown'?0:1)+' / 1 · 已验证 '+count))
      assert.ok(summary.includes((count?'已验证':name==='changed'?'核验未通过':'待核实')+' · sample.txt'))
      if(name==='changed')assert.match(summary,/核验未通过 1/)
      if(name==='unknown')assert.match(summary,/结果待核对 1/)
      if(name==='ambiguous')assert.match(summary,/待核实 1/)
    }
    assert.equal(summary.includes('a'.repeat(64)),name==='verified'||name==='mixed')
    assert.equal(summary.includes('123 B'),name==='verified'||name==='mixed')
    assert.doesNotMatch(await m.innerText(),/sample.txt|a{64}/)
    await r.locator(':scope > summary').click()
  }
  assert.deepEqual(errors,[])
  console.log("PASS",variants.length)
}finally{await app.close()}
