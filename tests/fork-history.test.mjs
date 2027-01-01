import {Scheduler} from '../src/jobs.mjs'
import {decisionAction} from '../src/branch-decisions.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import {Store} from '../src/store.mjs'
import {finishFixture} from './fixture-finished.mjs'
import {effectiveNotes,updateNotes} from '../src/rolling-memory.mjs'

function fixture(t){
  const d=fs.mkdtempSync(path.join(os.tmpdir(),'tc-forks-'))
  t.after(()=>fs.rmSync(d,{recursive:true,force:true}))
  const project=path.join(d,'P')
  fs.mkdirSync(project)
  const reopen=()=>new Store(path.join(d,'data'),project)
  const db=reopen()
  db.select('local','demo')
  const add=(text,args={})=>{
    const c=db.begin(text,[],args),step=c.turns.at(-1)
    finishFixture(step)
    Object.assign(step,{end:Date.now(),items:[{kind:'text',content:'答复 '+text}]})
    updateNotes(c,step,db.prefs);db.save(c)
    return c
  }
  return {db,project,add,reopen}
}
test('an earlier cut includes only readable completed revisions and never copies later notes, approvals or files',t=>{
  const {db,project,add,reopen}=fixture(t)
  const input='cedar-1708',never='FutureSail87'
  add('Private89',{omitMemory:true})
  const c=add(input,{mediaInput:[{name:'draft.txt',text:'hello local'}]})
  const first=c.turns.at(-1)
  first.goal={state:'active'}
  first.items.push({kind:'tool',done:true,summary:'sensitiveTool'})
  first.inserts=[{text:'UnusedQ',used:false}]
  first.workers=[{name:'TestWorker',status:'done'}]
  first.access='full'
  c.grants=[{id:'do-not-copy'}]
  db.save(c)
  const next=add(never)
  next.title=never;next.memory='private later '+never
  next.compression={count:1,summary:'LaterContext'}
  db.save(next)
  db.change({memories:{[project]:never}})
  db.branch(next.id,first.id)
  const child=db.prefs.chat,fork=db.get(child)
  assert.equal(fork.turns.length,1)
  assert.equal(fork.turns[0].prompt,input)
  assert.equal(fork.options.access,'ask')
  assert.doesNotMatch(JSON.stringify([fork,effectiveNotes(db,fork)]),/Private89|FutureSail87|do-not-copy|sensitiveTool|TestWorker|UnusedQ|LaterContext/)
  const media=first.media[0]
  assert.equal(db.mediaPreview(child,first.id,media.id).text,'hello local')
  assert.deepEqual(fs.readdirSync(db.dir(child)),['chat.json'])
  assert.doesNotMatch(fs.readFileSync(path.join(db.dir(child),'chat.json'),'utf8'),/cedar-1708|hello local/)
  const own=add('ForkSeed')
  assert.equal(db.get(next.id).turns.length,3)
  assert.doesNotMatch(JSON.stringify(effectiveNotes(db,next)),/ForkSeed/)
  assert.equal(own.turns[0].prompt,input)
  const reloaded=reopen()
  assert.equal(reloaded.get(child).turns[0].prompt,input)
  assert.equal(reloaded.mediaPreview(child,first.id,media.id).text,'hello local')
})
test('editing, hiding, or recycling the ancestor leaves no readable inherited data or new permissions',t=>{
  const {db,add,reopen}=fixture(t)
  const orig=add('KeepBase17',{mediaInput:[{name:'draft.txt',text:'original'}]})
  const step=orig.turns[0]
  db.branch(orig.id,step.id)
  const child=db.prefs.chat
  const same=db.get(child)
  same.compression={count:1,summary:'KeepBase17'}
  db.save(same)
  const next=add('AfterOnly')
  orig.turns[0].items[0].content='LaterVersion'
  db.save(orig)
  const expired=db.get(child)
  assert.equal(expired.turns.at(-1).prompt,'AfterOnly')
  assert.doesNotMatch(JSON.stringify(expired),/KeepBase17|LaterVersion/)
  assert.throws(()=>db.mediaPreview(child,step.id,step.media[0].id))
  db.save(next)
  assert.doesNotMatch(JSON.stringify(reopen().get(child)),/KeepBase17|LaterVersion/)
  db.open(orig.id)
  db.branch(orig.id,step.id)
  const branch=db.prefs.chat
  assert.match(JSON.stringify(db.get(branch)),/LaterVersion/)
  db.change({noteBlocks:{[orig.id]:{[step.id]:'all'}}})
  assert.doesNotMatch(JSON.stringify(db.get(branch)),/KeepBase17|LaterVersion/)
})
test('desk remains readable while the parent is working, with no future project context',t=>{
  const {db,add}=fixture(t)
  const orig=add('initialDone'),last=db.begin('NotYet',[])
  last.turns.at(-1).status='running'
  last.followups=[{text:'StillLater'}]
  db.save(last)
  db.branch(orig.id,orig.turns[0].id)
  const child=db.prefs.chat
  const later=last.turns.at(-1)
  finishFixture(later)
  later.end=Date.now()
  later.items=[{kind:'text',content:'NewBody'}]
  updateNotes(last,later,db.prefs)
  db.save(last)
  assert.doesNotMatch(JSON.stringify([db.get(child),effectiveNotes(db,db.get(child))]),/NotYet|StillLater|NewBody/)
})
test('changing project or restoring the source from the bin cannot restore inherited reads silently',t=>{
  const {db,add,reopen}=fixture(t)
  const p=add('BridgeSecret12')
  db.branch(p.id,p.turns[0].id)
  const id=db.prefs.chat
  assert.equal(db.get(id).turns[0].prompt,'BridgeSecret12')
  const ticket=db.bin.move(p.id,[])
  assert.doesNotMatch(JSON.stringify(db.get(id)),/BridgeSecret12/)
  db.bin.restore(ticket)
  assert.doesNotMatch(JSON.stringify(reopen().get(id)),/BridgeSecret12/)
  assert.equal(db.get(p.id).turns[0].prompt,'BridgeSecret12')
})

function related(t){
  const {db,add,reopen}=fixture(t)
  const parent=add('先保留第二页的标题')
  const start=()=>db.branch(parent.id,parent.turns[0].id)
  start()
  const other=add('同名图片 8 不动')
  db.open(parent.id)
  start()
  const source=add('同名图片 7 右移 5 毫米')
  source.turns.at(-1).items.push({kind:'tool',tool:'Write',summary:'NeverReplay'})
  db.save(source)
  const request=(target=other.id)=>({chat:source.id,turn:source.turns.at(-1).id,part:'prompt',text:'图片 7 右移 5 毫米',mode:'add',target})
  const preview=args=>decisionAction(db,{...args,action:'preview'})
  const commit=(args,proof)=>decisionAction(db,{...args,action:'commit',receipt:proof.receipt})
  return {parent,source,other,db,add,reopen,request,preview,commit}
}
test('three-way review takes only a confirmed fragment, one effect across repeat clicks and restart, with no tool log',t=>{
  const {source,other,parent,db,reopen,request,preview,commit}=related(t)
  const a=request(),p=preview(a)
  const choices=decisionAction(db,{action:'targets',chat:a.chat,turn:a.turn})
  assert.deepEqual(choices.map(x=>x.id),[parent.id,other.id])
  assert.match(p.anchor,/保留第二页/)
  assert.match(p.current,/图片 8 不动/)
  assert.equal(db.get(other.id).citations,undefined)
  assert.equal(commit(a,p).duplicate,false)
  for(let n=0;n<10;n++)assert.equal(commit(a,p).duplicate,true)
  const fresh=reopen()
  assert.equal(decisionAction(fresh,{...a,action:'commit',receipt:p.receipt}).duplicate,true)
  const dest=fresh.get(other.id)
  assert.equal(dest.citations.length,1)
  assert.match(effectiveNotes(fresh,dest).chatMemory,/图片 7 右移/)
  assert.doesNotMatch(JSON.stringify(dest),/NeverReplay/)
  assert.doesNotMatch(fs.readFileSync(path.join(fresh.dir(other.id),'chat.json'),'utf8'),/图片 7 右移/)
  assert.equal(fresh.get(source.id).turns.length,2)
  assert.equal(fresh.get(parent.id).turns.length,1)
  fresh.open(other.id)
  decisionAction(fresh,{action:'remove',chat:other.id,id:p.receipt})
  assert.deepEqual(fresh.get(other.id).citations,[])
})
test('stale targets, changed excerpts, another project and deleted sources cannot be committed or rehydrated',t=>{
  const {source,other,parent,db,reopen,request,preview,commit}=related(t)
  const a=request(parent.id),p=preview(a)
  assert.throws(()=>commit({...a,text:'右移 5 毫米'},p))
  assert.throws(()=>preview({...a,text:'NeverReplay'}))
  const changed=db.get(parent.id)
  changed.title='重命名'
  db.save(changed)
  assert.throws(()=>commit(a,p))
  const moved=db.get(other.id)
  moved.project+='/different';db.save(moved)
  assert.throws(()=>preview(request()))
  moved.project=parent.project;db.save(moved)
  assert.throws(()=>preview(request()))
  const current=preview(a)
  commit(a,current)
  db.bin.move(source.id,[])
  const next=reopen(),dest=next.get(parent.id)
  assert.equal(dest.citations[0].expired,true)
  assert.doesNotMatch(JSON.stringify([dest,effectiveNotes(next,dest)]),/图片 7 右移/)
})
test('a fresh preview is required to supersede one reference; revocation between preview and apply is final',t=>{
  const {source,other,db,request,preview,commit}=related(t)
  const a=request(),p=preview(a)
  commit(a,p)
  const b={...a,text:'右移 5 毫米',mode:'replace',replace:p.receipt}
  const second=preview(b)
  assert.throws(()=>commit({...b,mode:'add'},second))
  commit(b,second)
  const dest=db.get(other.id)
  assert.deepEqual(dest.citations.map(e=>e.excerpt),[b.text])
  const c={...a,text:'同名图片 7'},third=preview(c)
  db.change({noteBlocks:{[source.id]:{[a.turn]:'all'}}})
  assert.throws(()=>commit(c,third))
  assert.equal(db.get(other.id).citations[0].expired,true)
})
test('a revoked or modified inherited attachment cannot be read through an old preview handle',t=>{
  const {db,add}=fixture(t)
  const c=add('读附件',{mediaInput:[{name:'one.txt',text:'Before'}]})
  db.branch(c.id,c.turns[0].id)
  const child=db.get(db.prefs.chat),m=child.turns[0].media[0]
  fs.writeFileSync(db.mediaFile(c.id,c.turns[0].media[0]),'NewText')
  assert.throws(()=>db.mediaFile(child.id,m))
  assert.throws(()=>db.mediaPreview(child.id,c.turns[0].id,m.id))
})

test('a waiting run cannot start with a withdrawn source, and a running consumer loses its pending approval',async t=>{
  for(const running of [false,true]){
    const {db,add}=fixture(t)
    const c=add('WithdrawMe')
    db.branch(c.id,c.turns[0].id)
    const id=db.prefs.chat
    let calls=0
    const jobs=new Scheduler(db,()=>{},null,async({ask,controller})=>{
      calls++
      await ask({callId:'withdraw',summary:'write fragment'},controller.signal)
      return {}
    })
    db.change({parallel:running?1:0})
    const chat=db.begin('take this task',[])
    jobs.enqueue(chat,'')
    const e=jobs.get(id)
    if(running){
      for(let i=0;i<100&&!e.job.pending.size;i++)await new Promise(r=>setTimeout(r,5))
      assert.equal(e.job.pending.size,1)
    }
    else assert.equal(e.job,undefined)
    db.change({noteBlocks:{[c.id]:{[c.turns[0].id]:'all'}}})
    if(running){
      assert(e.job.controller.signal.aborted)
      await e.job.done
    }
    db.change({parallel:2})
    jobs.drain()
    assert.equal(calls,running?1:0)
    assert.equal(db.get(id).turns.at(-1).status,'stopped')
    assert.doesNotMatch(JSON.stringify(db.get(id)),/WithdrawMe/)
  }
})

test('bringing back a selection checks each quote, records once and allows independent withdrawal',t=>{
  const {db,source,other,request,reopen,preview,commit}=related(t)
  const partial={...request(),text:'同名图片 7',extra:[{part:'reply',text:'右移 5 毫米'}]}
  const p=preview(partial)
  assert.deepEqual(p.selection,[{part:'prompt',text:partial.text},...partial.extra])
  assert.throws(()=>commit({...partial,extra:[]},p))
  assert.equal(db.get(other.id).citations,undefined)
  assert.equal(commit(partial,p).duplicate,false)
  const fresh=reopen()
  const replay=()=>decisionAction(fresh,{...partial,action:'commit',receipt:p.receipt})
  for(let n=0;n<100;n++)assert.equal(replay().duplicate,true)
  const get=()=>fresh.get(other.id)
  assert.equal(get().citations.length,2)
  assert.deepEqual(get().citations.map(q=>q.excerpt),[partial.text,partial.extra[0].text])
  assert.doesNotMatch(fs.readFileSync(path.join(fresh.dir(other.id),'chat.json'),'utf8'),/右移 5 毫米|NeverReplay/)
  assert.throws(()=>decisionAction(fresh,{...partial,extra:[],action:'commit',receipt:p.receipt}))
  fresh.open(other.id)
  decisionAction(fresh,{action:'remove',chat:other.id,id:get().citations[1].id})
  assert.deepEqual(get().citations.map(q=>q.excerpt),[partial.text])
  fresh.open(source.id)
  assert.throws(replay)
  assert.equal(get().citations.length,1)
})
test('a selection cannot import unverified, duplicate, overlapping, changed or previously withdrawn content',t=>{
  const {db,request,preview,commit,source,other}=related(t)
  const a={...request(),text:'同名图片 7'}
  for(const extra of [[{part:'reply',text:'NeverReplay'}],[{part:'prompt',text:'同名图片 7'}],
    [{part:'prompt',text:'图片 7 右移'}],[{part:'summary',text:'同名'}],true,[null],Array(5).fill({part:'prompt',text:'右移'})]){
    assert.throws(()=>preview({...a,extra}))
  }
  const pick={...a,extra:[{part:'reply',text:'右移 5 毫米'}]}
  const p=preview(pick)
  db.change({noteBlocks:{[source.id]:{[a.turn]:'all'}}})
  assert.throws(()=>commit(pick,p))
  assert.equal(db.get(other.id).citations,undefined)
})
test('discarding the oldest withdrawn references cannot make old approvals usable again',t=>{
  const {db,request,preview,commit,other}=related(t)
  const a=request(),p=preview(a)
  commit(a,p)
  const c=db.get(other.id),first=c.decisions[0]
  first.revoked=Date.now()
  for(let n=1;n<200;n++)c.decisions.push({...first,id:'removed'+n})
  db.save(c)
  const next=preview(a)
  assert.notEqual(next.receipt,p.receipt)
  commit(a,next)
  assert.throws(()=>commit(a,p))
  const after=db.get(other.id)
  assert.equal(after.citations.length,1)
  assert(after.decisions.length<=200)
})
