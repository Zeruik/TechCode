import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import {spawnSync} from 'node:child_process'
import {Store} from '../src/store.mjs'
import {execute} from '../src/actions.mjs'
import {prepareWrite,inspectWrites} from '../src/write-evidence.mjs'
import {runSummary} from '../src/run-state.mjs'
import {workMap} from '../src/work-map.mjs'

function tree(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tc-file-audit-'))
  const project=path.join(root,'临时 项目')
  const data=path.join(root,'data')
  fs.mkdirSync(project)
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:3}))
  return {root,project,data}
}

// Exit in a separate process between the real rename and the tool result.
// No hooks in the product or third-party services are needed.
const crashWriter=`
import {Store} from './src/store.mjs'
import {Jobs} from './src/jobs.mjs'
import {execute} from './src/actions.mjs'
const store=new Store(process.argv[1],process.argv[2])
store.select('local','sample')
const c=store.begin('核对两份资料并输出报告',[],{companion:'fixture'})
c.draft='draft'
c.followups=[{text:'only after review',id:'waiting'}]
const jobs=new Jobs(store,()=>{})
jobs.launch(c,'',{phoneApproval:()=>true},async opts=>{
  const {emit,ask,controller}=opts,signal=controller.signal
  const callId='write-b'
  emit({type:'tool',tool:'Read',summary:'a.txt',callId:'read-a'})
  emit({type:'toolResult',text:'synthetic',callId:'read-a',failed:false})
  emit({type:'tool',tool:'Delegate',summary:'2',callId:'batch'})
  for(const round of ['worker-b','worker-c']){
    emit({type:'worker',worker:{name:round,round,status:'running',delegateId:'batch'}})
  }
  emit({type:'tool',tool:'Write',summary:'c.txt',round:'worker-c',worker:'worker-c',callId:'write-c'})
  emit({type:'toolResult',text:'refused',callId:'write-c',failed:true})
  emit({type:'worker',worker:{name:'worker-c',round:'worker-c',delegateId:'batch',status:'error'}})
  await execute({...opts,signal,announce:summary=>emit({type:'tool',callId,tool:'Write',summary,round:'worker-b',worker:'worker-b'}),
    confirm:q=>ask({...q,callId,tool:'Write'},signal),
    prepareWrite:(name,after)=>emit({type:'writeIntent',callId,name,after}),
    timeline:{add:()=>process.exit(93)}},{name:'Write',input:{file_path:'b.txt',content:'B 已完成'}})
})
await jobs.done
console.error(c.turns.at(-1).error)
process.exit(4)`

test('interrupted approved file can be reconciled without replay or granting a retry',t=>{
  const {root,project,data}=tree(t)
  const child=spawnSync(process.execPath,['--input-type=module','-e',crashWriter,data,project],{encoding:'utf8',timeout:30000})
  assert.equal(child.status,93,child.stderr)
  const store=new Store(data,project)
  const c=store.get(store.prefs.chat)
  const last=c.turns.at(-1),b=path.join(project,'b.txt')
  assert.equal(runSummary(last).phase,'unknown')
  assert.equal(c.draft,'draft')
  assert(c.paused&&c.followups.length===1)
  assert.equal(workMap(last).nodes.find(n=>n.id==='a3').state,'failed')
  assert.equal(workMap(last).nodes.find(n=>n.id==='a4').state,'unknown')
  const stat=fs.statSync(b)
  const proof=()=>inspectWrites(project,last).checked
  for(let n=0;n<5;n++)assert.deepEqual(proof(),[{id:'write-b',state:'match'}])
  assert.equal(fs.statSync(b).mtimeMs,stat.mtimeMs)
  assert.deepEqual(fs.readdirSync(project),['b.txt'])
  assert.equal(inspectWrites(project,last,()=>true).checked[0].state,'unknown')
  assert.throws(()=>store.retryInput(c.id,last.id))
  assert.throws(()=>store.begin('继续',[]),/核对/)
  const fresh=store.begin('只查缺失的一份材料',[])
  assert.deepEqual(fresh.followups,c.followups)
  assert.equal(fresh.turns.at(-1).retryOf,undefined)
  const copy=structuredClone(last)
  copy.items.at(-1).summary='other.txt'
  fs.writeFileSync(path.join(project,'other.txt'),fs.readFileSync(b))
  assert.equal(inspectWrites(project,copy).checked[0].state,'unknown')
  fs.writeFileSync(b,'B 已变动')
  assert.equal(proof()[0].state,'changed')
  fs.rmSync(b)
  assert.equal(proof()[0].state,'unknown')
  fs.linkSync(path.join(project,'other.txt'),b)
  assert.equal(proof()[0].state,'unknown')
  fs.renameSync(project,path.join(root,'previous'))
  fs.mkdirSync(project)
  fs.writeFileSync(b,'B 已完成')
  assert.equal(proof()[0].state,'unknown')
  assert.throws(()=>inspectWrites(project,{...last,borrowed:true}))
  assert.throws(()=>inspectWrites(project,{...last,status:'running'}))
})

test('interrupted snapshots never include absolute or external writes',t=>{
  const {project,root}=tree(t)
  const turn={id:'a'}
  const item={id:'b',kind:'tool',tool:'Write',summary:'inside.txt',patch:{after:'content'}}
  const prepare=i=>prepareWrite(project,turn,i,i.summary,'content')
  assert(prepare(item))
  assert.equal(prepare({...item,summary:path.join(root,'other.txt')}),undefined)
  assert.equal(prepare({...item,denied:true}),undefined)
  assert.equal(prepare({...item,patch:{after:'other'}}),undefined)
  assert.throws(()=>prepare({...item,summary:'../other.txt'}))
  assert.throws(()=>prepare({...item,summary:'.env'}))
})

test('lost journal, stop and revision change during preparation prevent the actual commit',async t=>{
  const {project}=tree(t)
  const destination=path.join(project,'write.txt')
  for(const event of ['full','abort','drift']){
    const ctrl=new AbortController()
    const opts={project,signal:ctrl.signal,mode:'review',announce(){},confirm:async()=>true,prepareWrite(){
      if(event==='full')throw Error('failed')
      if(event==='abort')ctrl.abort()
      if(event==='drift')fs.writeFileSync(destination,'changed')
    }}
    await assert.rejects(execute(opts,{name:'Write',input:{file_path:'write.txt',content:'original'}}))
    if(event==='drift')assert.equal(fs.readFileSync(destination,'utf8'),'changed')
    else assert(!fs.existsSync(destination))
  }
})
