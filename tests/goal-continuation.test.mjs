import test from 'node:test'
import assert from 'node:assert/strict'
import * as goals from '../src/goals.mjs'

const make=(extra={})=>goals.startGoal({text:'核对每个文件的页码',limit:2,...extra})
const persistent=()=>make({mode:'persistent',limit:0})

test('A continuation buys exactly the newly confirmed bounded allowance, even after ten or more past rounds',()=>{
  const legacy={id:'first',state:'paused',text:'检查',limit:10,used:10,steps:[{state:'active',evidence:'前十项通过'}],elapsed:100}
  const chat={turns:[{goal:legacy}]}
  const next=goals.startGoal({previous:'first',text:legacy.text,limit:2},chat)
  assert.equal(next.used,10)
  assert(goals.proceed(next));assert(goals.proceed(next));assert(!goals.proceed(next))
  assert.equal(next.used,12)
  assert.equal(next.reason,'budget')
  assert.equal(legacy.used,10)
  assert.equal(next.elapsed,100)
  assert.notEqual(next.id,legacy.id)
  const once=goals.startGoal({previous:'first',text:legacy.text,limit:0},chat)
  assert(!goals.proceed(once))
  assert.throws(()=>goals.startGoal({previous:'first',text:legacy.text,mode:'no-guards',limit:1},chat))
})
test('Persistent goals have no ten-turn ceiling when distinct observations arrive',()=>{
  const g=persistent(),watch=goals.watchGoal(g)
  for(let i=0;i<125;i++){
    watch.observe('Read',String(i),'文件 '+i)
    assert.equal(watch.follow('继续'),true)
  }
  assert.equal(g.used,125)
  goals.report(g,{state:'review',evidence:'125 份均有页码'})
  assert(!watch.follow('已核验'))
  goals.finishGoal({status:'done',goal:g,start:10,end:20})
  assert.equal(g.state,'review')
})
test('Changing claims do not constitute progress. Even successful repeated tool loops must pause',()=>{
  const g=persistent(),watch=goals.watchGoal(g)
  for(let i=0;i<12&&g.state==='active';i++){
    goals.report(g,{state:'active',evidence:'我还在努力 '+i})
    watch.observe('GoalStatus','claim:'+i,'已记录进度。')
    watch.follow('还在继续 '+i)
  }
  assert.equal(g.state,'paused')
  assert.equal(g.reason,'stalled')
  const h=persistent(),other=goals.watchGoal(h)
  for(let i=0;i<30&&h.state==='active';i++)other.observe('Read',String(i%2),'完全一样的文件')
  assert.equal(h.state,'paused')
  assert.equal(h.reason,'stalled')
})
test('A denied or uncertain action cannot trigger the next instruction, review or an automatic replay',()=>{
  const g=persistent(),watch=goals.watchGoal(g)
  watch.observe('Write','x','用户拒绝了操作。',true)
  assert.equal(g.reason,'denied')
  assert.equal(g.state,'paused')
  assert(!watch.follow('已解决'))
  assert.throws(()=>goals.report(g,{state:'review',evidence:'已完成'}))
  const h=persistent()
  goals.finishGoal({status:'stopped',goal:h,start:10,end:15,items:[{kind:'tool',tool:'Computer'}]})
  assert.equal(h.reason,'uncertain')
  assert.equal(h.state,'paused')
})
test('Verified receipts belong to the goal. Resume makes no promise that the file still exists',()=>{
  const g=persistent()
  goals.report(g,{state:'active',evidence:'已写第一节'})
  goals.finishGoal({status:'stopped',goal:g,start:10,end:15,items:[],artifacts:[{file:'a.md',verified:true,bytes:12,sha256:'1'.repeat(64)}]})
  assert.equal(g.reason,'stopped')
  const n=goals.startGoal({previous:g.id,text:g.text,limit:0},{turns:[{goal:g}]})
  assert.equal(n.mode,'bounded')
  assert(!goals.proceed(n))
  assert.match(goals.goalContext(n),/a\.md/)
  assert.match(goals.goalContext(n),/已写第一节/)
  assert.match(goals.goalContext(n),/核对/)
})

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {bindGoal,recordGoalFiles,acceptGoal} from '../src/goal-receipts.mjs'

test('Interrupted actions are reconciled in a separate read-only round. An old approval is never inferred',()=>{
  const prior=persistent()
  prior.state='paused';prior.reason='uncertain'
  const resume=g=>goals.startGoal({previous:g.id,text:g.text,limit:0,mode:'persistent'},{turns:[{goal:g}]})
  const first=resume(prior)
  assert.equal(first.verifyOnly,true)
  assert.equal(goals.proceed(first),false)
  goals.report(first,{state:'review',evidence:'无需核对。'})
  goals.finishGoal({goal:first,status:'done',items:[]})
  assert.equal(first.state,'paused')
  assert.equal(first.reason,'uncertain')
  const second=resume(first)
  goals.finishGoal({goal:second,status:'done',items:[{kind:'tool',tool:'Read',done:true}]})
  assert.equal(second.reason,'checked')
  assert.equal(second.state,'paused')
  assert(!resume(second).verifyOnly)
})
test('No identical committed write executes twice on the same goal, across stops and restarts',()=>{
  const g=persistent(),watch=goals.watchGoal(g)
  const digest='1'.repeat(64)
  assert(watch.permits('Write',digest))
  watch.observe('Write',digest,'保存成功')
  assert(watch.permits('Read',digest))
  assert(!watch.permits('Write',digest))
  assert.equal(g.reason,'duplicate')
  const h=goals.startGoal({text:g.text,limit:2,previous:g.id},{turns:JSON.parse(JSON.stringify([{goal:g}]))})
  const resumed=goals.watchGoal(h)
  assert(resumed.permits('Write','2'.repeat(64)))
  assert(!resumed.permits('Write',digest))
})
test('Goal documents require a live receipt and valid local target. A stale file or corrupt index cannot break job cleanup',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-g-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const g=persistent(),f=path.join(root,'report.md')
  bindGoal(root,g)
  fs.writeFileSync(f,'A')
  const turn={goal:g,status:'done',items:[{kind:'tool',tool:'Write',summary:'./report.md',done:true,patch:{after:'A'}}],
    artifacts:[{file:'./report.md',verified:true,bytes:1,sha256:'a'.repeat(64)}]}
  goals.report(g,{state:'review',evidence:'report.md'})
  recordGoalFiles(root,turn);goals.finishGoal(turn)
  assert.equal(g.receipts.length,1)
  assert.equal(g.receipts[0].file,'report.md')
  fs.writeFileSync(f,'B')
  assert.throws(()=>acceptGoal(root,g))
  const next=goals.startGoal({text:g.text,previous:g.id,limit:1},{turns:[turn]})
  assert.throws(()=>bindGoal(root,next),/更改/)
  fs.writeFileSync(f,'A')
  bindGoal(root,next)
  const bad={status:'done',goal:{...g,receipts:[null]}}
  assert.doesNotThrow(()=>recordGoalFiles(root,bad))
  assert.equal(bad.goal.state,'paused')
  assert.equal(bad.status,'error')
})

test('One clean read must not conceal a partial, denied, interrupted or failed read-only check',()=>{
  const observed={kind:'tool',tool:'Read',done:true}
  for(const [other,status,reason] of [
    [{kind:'tool',tool:'Read',done:true,failed:true},'done','uncertain'],
    [{kind:'tool',tool:'Glob',done:false},'done','uncertain'],
    [{kind:'tool',tool:'Grep',done:true,denied:true},'done','denied'],
    [null,'stopped','uncertain'],[null,'error','uncertain']
  ]){
    const goal={...persistent(),verifyOnly:true}
    goals.finishGoal({goal,status,items:[observed,other].filter(Boolean)})
    assert.equal(goal.state,'paused')
    assert.equal(goal.reason,reason)
    assert.equal(goals.needsRecheck(goal),true)
  }
})
test('Explicitly blocked checks cannot be misreported as verified',()=>{
  const goal={...persistent(),verifyOnly:true}
  goals.report(goal,{state:'paused',evidence:'没有找到目标文档，现有目录不包含所需资料。'})
  goals.finishGoal({goal,status:'done',items:[{kind:'tool',tool:'Glob',done:true}]})
  assert.equal(goal.state,'paused')
  assert.equal(goal.reason,'uncertain')
})

test('A scheduled run rejects repeated successful document writes without blocking a later run',()=>{
  for(const tool of ['Write','Edit']){
    const w=goals.watchGoal(null,true)
    w.observe(tool,'a','failed',true)
    assert.ok(w.permits(tool,'a'))
    w.observe(tool,'a','saved')
    assert.throws(()=>w.permits(tool,'a'),/已停止重复操作/)
    assert.ok(w.permits(tool,'b'))
    assert.ok(w.permits('Read','a'))
    assert.ok(goals.watchGoal(null,true).permits(tool,'a'))
  }
})
