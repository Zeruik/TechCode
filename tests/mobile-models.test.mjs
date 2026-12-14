import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {randomUUID} from 'node:crypto'
import {MobileModels} from '../src/mobile-models.mjs'
import {localContextKey} from '../src/local-profile.mjs'
import {Store} from '../src/store.mjs'
import {Scheduler} from '../src/jobs.mjs'
import {CompanionHost} from '../src/companion-host.mjs'
import {TaskLedger} from '../src/task-ledger.mjs'
import {TaskPort} from '../src/task-port.mjs'

function fixture(t,onRun){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'model-port-'))
  const root=path.join(dir,'work'),loose=path.join(dir,'sandbox')
  fs.mkdirSync(root);fs.mkdirSync(loose)
  const store=new Store(path.join(dir,'data'),loose)
  const model='qwen3.5:4b',device='phone',relay='https://test.example/v1'
  store.project(root)
  store.select('local',model,{url:'http://127.0.0.1:11434',kind:'ollama',model,context:16384})
  store.change({relay,mode:'review',access:'ask',effort:{['local/'+model]:'none'}})
  const c=store.begin('prior-local-text',[],{localService:store.prefs.localService,effort:'none'})
  c.turns[0].status='done';store.save(c)
  const ledger=new TaskLedger(path.join(dir,'events.sqlite'))
  t.after(()=>{ledger.close();fs.rmSync(dir,{recursive:true,force:true})})
  const catalog={epochs:{},view:()=>({
    verified:{local:true,deepseek:true,openai:true,relay:true},
    saved:{deepseek:'stored',openai:false,relay:'session'},
    catalog:{
      local:{items:[{id:model,levels:['none','enabled'],localContext:16384}]},
      openai:{items:[{id:'gpt-6.2-astra'}]},
      deepseek:{items:[{id:'deepseek-v4-pro',levels:['high','max'],default:'high'}]},
      relay:{items:[{id:'service-ai',name:'private user label'}]}
    }})}
  const vault={key:async id=>'fake-in-memory-'+id}
  const models=new MobileModels(store,catalog,vault)
  const grants=models.authorize(true,models.connections().filter(x=>x.id!=='local').map(x=>x.token))
  const calls=[]
  const jobs=new Scheduler(store,()=>{},null,async ctx=>{
    calls.push({provider:ctx.provider,effort:ctx.effort,model:ctx.model,relay:ctx.relay,key:ctx.key,
      memory:ctx.memory,team:ctx.team,access:ctx.access,context:ctx.localService?.context})
    if(onRun)await onRun(ctx)
    return {}
  })
  const host=new CompanionHost({store,jobs,models})
  const {dev,ino}=fs.statSync(root,{bigint:true})
  const s=host.session={confirmed:true,device,grants,root,dev,ino,end:Date.now()+100000}
  jobs.mobileAllowed=chat=>host.accepts(chat)
  const port=new TaskPort({store,ledger,root,jobs,device,control:true,valid:()=>host.active(s)&&s.confirmed,
    menu:(chat,active)=>models.menu(grants,chat,active,device),unlock:id=>models.unlock(grants,id),
    start:(...args)=>models.start(jobs,grants,...args)})
  const request=(op,thread=c.id)=>({op,v:1,device,thread,project:port.project})
  const history=thread=>port.handle(request('thread.history',thread))
  const start=(selection,thread,cloudConfirmed=true)=>{
    const {turn,revision}=history(thread)
    return {...request('turn.start',thread),selection,cloudConfirmed,turn,revision,text:'new',id:randomUUID()}
  }
  const done=async()=>{for(const e of jobs.entries.values())await e.job?.done}
  return {calls,store,c,start,port,history,done,catalog,vault,host,models,jobs,grants}
}
const cloud={provider:'deepseek',model:'deepseek-v4-pro',effort:'max'}

test('attachment is bound to the matching accepted turn only, chat does not downgrade future work',async t=>{
  const turns=[]
  const {c,port,store,history,start,done}=fixture(t,ctx=>turns.push(ctx))
  const meta=history(),phone=meta.selection
  assert(meta.phone.chat&&meta.phone.attachments)
  const req={...start(phone),kind:'chat'}
  const note=Buffer.from('合成测试资料')
  const part={...req,op:'attachment.add',kind:'text',index:0,name:'说明.md',bytes:note.length,chunk:note.toString('base64')}
  await assert.rejects(port.submit({...part,device:'else'}))
  await assert.rejects(port.submit({...part,revision:'stale'}))
  const {upload}=await port.submit(part)
  assert.equal(turns.length,0)
  assert((await port.submit({...req,upload})).accepted)
  await done()
  assert.equal(turns.length,1)
  assert(turns[0].chatOnly)
  assert.equal(turns[0].mode,'read')
  assert.deepEqual(turns[0].mediaInput,[{name:part.name,text:note.toString()}])
  const saved=store.get(c.id).turns.at(-1),item=history().items.at(-1)
  assert.equal(store.mediaPreview(c.id,saved.id,saved.media[0].id).text,note.toString())
  assert.deepEqual(item.attachments,[{name:part.name,kind:'text'}])
  assert(!JSON.stringify(item).includes(note.toString()))
  assert.equal(item.kind,'chat')
  assert.equal(item.model,phone.model)
  assert.equal(item.effort,phone.effort)
  assert.equal(item.receipt.provider,phone.provider)
  assert.equal(history().kind,'chat')
  const row=port.handle({...req,op:'thread.list',kind:undefined}).rows[0]
  assert.equal(row.kind,'chat')
  assert.equal(row.model,phone.model)
  assert((await port.submit({...req,upload})).duplicate)
  assert.equal(turns.length,1)
  await port.submit({...start(phone),kind:'work'})
  await done()
  assert.equal(turns.length,2)
  assert(!turns[1].chatOnly)
  assert.equal(turns[1].mode,'review')
  assert(!turns[1].mediaInput?.length)
  assert.equal(history().kind,'work')
  assert.equal(history().items.at(-2).kind,'chat')
})

test('new chat with a staged attachment requires explicit cloud confirmation and cannot be replayed to another thread',async t=>{
  const turns=[]
  const {port,c,history,done}=fixture(t,ctx=>turns.push(ctx))
  const base={device:'phone',project:port.project,v:1,thread:null,turn:null}
  const draft=port.handle({...base,op:'thread.draft'})
  const req={...base,id:randomUUID(),revision:draft.revision,selection:cloud,op:'thread.start',kind:'chat',text:'讨论附件'}
  const {upload}=await port.submit({...req,op:'attachment.add',kind:'text',index:0,name:'note.txt',bytes:3,chunk:'YWJj'})
  await assert.rejects(port.submit({...req,upload}))
  const existing=history(c.id)
  await assert.rejects(port.submit({...req,id:randomUUID(),op:'turn.start',thread:c.id,turn:existing.turn,revision:existing.revision,upload,cloudConfirmed:true}))
  assert.equal(turns.length,0)
  const {thread}=await port.submit({...req,upload,cloudConfirmed:true})
  await done()
  assert.notEqual(thread,c.id)
  assert.equal(turns.length,1)
  assert.equal(turns[0].provider,cloud.provider)
  assert.equal(turns[0].mediaInput[0].text,'abc')
  assert.equal(history(thread).items[0].kind,'chat')
})

test('a JPEG reaches a vision model once without returning its bytes in history',async t=>{
  const turns=[]
  const {port,catalog,history,start,done}=fixture(t,ctx=>turns.push(ctx))
  const {default:sharp}=await import('sharp')
  const bytes=await sharp({create:{width:16,height:8,channels:3,background:'#4580ff'}}).jpeg().toBuffer()
  const chunk=bytes.toString('base64')
  const oldView=catalog.view
  for(const vision of [false,true]){
    catalog.view=()=>{const v=oldView();v.catalog.local.items[0].vision=vision;return v}
    const req={...start(history().selection),kind:'chat'}
    const {upload}=await port.submit({...req,op:'attachment.add',kind:'image',index:0,bytes:bytes.length,name:'颜色.jpg',chunk})
    assert(upload)
    if(!vision){
      await assert.rejects(port.submit({...req,upload}))
      assert.equal(turns.length,0)
      continue
    }
    assert((await port.submit({...req,upload})).accepted)
    await done()
    assert.equal(turns.length,1)
    assert.equal(turns[0].mediaInput[0].image,chunk)
    assert(!JSON.stringify(history()).includes(chunk))
  }
})

test('Pairing only offers usable connections, never keys, relay addresses or vendor-supplied labels',t=>{
  const {history,models,grants}=fixture(t)
  const menu=history()
  assert.deepEqual(menu.providers.map(p=>p.id).sort(),['deepseek','local','relay'])
  // 11434 can occur inside a randomly generated UUID or a revision digest.
  // Check those fields structurally and check all other fields for literals.
  assert.match(menu.revision,/^[a-f0-9]{64}$/)
  assert.match(menu.turn,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
  assert.equal(menu.items.length,1)
  assert.equal(menu.items[0].id,menu.turn)
  const safeFields={...menu,turn:null,revision:null,items:menu.items.map(t=>({...t,id:null}))}
  assert(!/private user label|test\.example|fake-in-memory|11434|127\.0\.0\.1|https?:\/\/|"(?:token|key|url|endpoint|relay|binding)":/i.test(JSON.stringify(safeFields)))
  for(const provider of menu.providers)assert.deepEqual(Object.keys(provider).sort(),['id','models','name'])
  assert.equal(menu.selection.provider,'local')
  assert.equal(menu.selection.effort,'none')
  assert.deepEqual(menu.providers.find(p=>p.id==='deepseek').models[0].levels,['none','high','max'])
  assert.throws(()=>models.authorize(false,['deepseek']))
  assert.deepEqual(models.authorize(false),[])
  assert.equal(grants.length,3)
})

test('Mobile choices reach the real scheduler, survive a turn and follow later desktop changes',async t=>{
  const {port,history,calls,start,done,store,c}=fixture(t)
  const choice={...history().selection,effort:'enabled'}
  await port.submit(start(choice))
  await done()
  assert.equal(calls[0].effort,'enabled')
  assert.equal(calls[0].context,16384)
  assert.equal(history().selection.effort,'enabled')
  assert.equal(history().desktopSelection.effort,'none')
  const current=store.get(c.id)
  current.options.effort='enabled'
  store.save(current)
  assert.equal(history().desktopSelection,undefined)
  assert.equal(history().selection.effort,'enabled')
})

test('Switching providers creates one independent background chat and duplicate receipts retain its ID',async t=>{
  const {port,start,history,done,store,c,calls}=fixture(t)
  const msg=start(cloud)
  const receipt=await port.submit(msg)
  await done()
  assert(receipt.thread&&receipt.thread!==c.id)
  assert.deepEqual(await port.submit(msg),{...receipt,duplicate:true})
  assert.equal(calls.length,1)
  assert.deepEqual(calls[0],{...cloud,key:'fake-in-memory-deepseek',access:'ask',team:null,
    relay:undefined,memory:undefined,context:undefined})
  assert.equal(store.prefs.chat,c.id)
  assert.equal(store.get(c.id).turns.length,1)
  assert.equal(store.get(receipt.thread).turns.length,1)
  assert(!JSON.stringify(store.get(receipt.thread)).includes('prior-local-text'))
  assert(!JSON.stringify(store.get(receipt.thread)).includes('fake-in-memory'))
  assert.deepEqual(history(receipt.thread).selection,cloud)
  const again=await port.submit(start({...cloud,effort:'none'},receipt.thread))
  await done()
  assert.equal(again.thread,undefined)
  assert.equal(calls[1].effort,'none')
  assert.equal(store.get(receipt.thread).turns.length,2)
})

test('No unapproved model, cloud, forged endpoint, stale effort, rotated connection or stale session',async t=>{
  const {port,start,calls,catalog,store,history,vault,host}=fixture(t)
  for(const fake of [{...cloud,effort:'low'},{...cloud,model:'not-in-list'},
    {...cloud,endpoint:'https://test.example'}, {...cloud,provider:'openai'}]){
    await assert.rejects(port.submit(start(fake)))
  }
  await assert.rejects(port.submit(start(cloud,undefined,false)))
  const stale=start(cloud)
  catalog.epochs.deepseek=1
  await assert.rejects(port.submit(stale))
  assert(!history().providers.some(p=>p.id==='deepseek'))
  vault.key=async()=>{host.stop();return 'never-use'}
  await assert.rejects(port.submit(start({provider:'relay',model:'service-ai',effort:'auto'})))
  assert.equal(calls.length,0)
  assert.equal(store.history.size,1)
})

test('A delegated cloud turn keeps its model, rejects unconfirmed followups, and pauses when the grant changes',async t=>{
  const {jobs,port,history,start,calls,catalog,store}=fixture(t)
  const run=jobs.agent
  let finish
  const gate=new Promise(resolve=>{finish=resolve})
  jobs.agent=async ctx=>{await gate;return run(ctx)}
  const {thread}=await port.submit(start(cloud))
  const {turn,revision}=history(thread)
  const follow=op=>({op,v:1,device:port.device,thread,turn,project:port.project,revision,text:'follow up',id:randomUUID()})
  for(const op of ['turn.queue','turn.steer']){
    await assert.rejects(port.submit(follow(op)))
    await assert.rejects(port.submit({...follow(op),cloudConfirmed:true,selection:cloud}))
  }
  await port.submit({...follow('turn.queue'),cloudConfirmed:true})
  const entry=jobs.get(thread)
  assert.throws(()=>jobs.followBound(thread,turn,'queue','from another device'))
  assert.equal(entry.chat.followups.length,1)
  catalog.epochs.deepseek=1
  finish()
  await entry.job.done
  assert.equal(calls.length,1)
  assert.equal(store.get(thread).followups.length,1)
  assert.equal(store.get(thread).paused,true)
  assert.equal(jobs.get(thread),undefined)
})

test('A local-only grant rejects pending cloud and never resolves an API key',async t=>{
  const {grants,models,vault,port,start,history}=fixture(t)
  grants.splice(0,grants.length,...models.authorize(true,[]))
  let opened=false
  vault.key=async()=>{opened=true}
  await assert.rejects(port.submit(start(cloud)))
  assert.equal(opened,false)
  assert.deepEqual(history().providers.map(x=>x.id),['local'])
})

function multiLocal(t){
  const f=fixture(t),{store,catalog,models,host}=f
  const other='qwen3.5:9b',primary=store.prefs.models.local
  store.change({localContexts:{[localContextKey(store.prefs.localService,other)]:4096},
    effort:{...store.prefs.effort,['local/'+other]:'enabled'}})
  const view=catalog.view()
  view.catalog.local.items.push({id:other,levels:['none'],localContext:16384})
  catalog.view=()=>view
  const abort=host.session.localProbe=new AbortController()
  const probes=[]
  models.inspect=async(id,profile,signal,items)=>{
    probes.push({id,profile,signal,items})
    return {id,levels:['none','enabled'],localContext:profile.context}
  }
  return {...f,primary,other,view,probes,abort}
}

test('Secondary Ollama models get their own verified reasoning levels and saved context without blocking polling',async t=>{
  const {primary,other,models,grants,history,start,port,store,done,calls,probes,abort,view,c}=multiLocal(t)
  const list=()=>history().providers.find(p=>p.id==='local').models
  assert.deepEqual(list().map(m=>m.id),[primary])
  await models.prepareLocal(models.authorize(false),abort.signal)
  assert.equal(probes.length,0)
  const pending=models.prepareLocal(grants,abort.signal)
  assert.deepEqual(list().map(m=>m.id),[primary])
  await pending
  assert.deepEqual(list()[1].levels,['none','enabled'])
  assert.equal(list()[1].effort,'enabled')
  await models.prepareLocal(grants,abort.signal)
  assert.equal(probes.length,1)
  assert.equal(probes[0].profile.context,4096)
  assert.equal(probes[0].profile.model,other)
  assert.equal(probes[0].items,view.catalog.local.items)
  assert.deepEqual(view.catalog.local.items[1].levels,['none'])
  const choice={provider:'local',model:other,effort:'enabled'}
  await port.submit(start(choice))
  await done()
  const turn=store.get(c.id).turns.at(-1)
  assert.equal(turn.window.size,4096)
  assert.equal(calls[0].context,turn.window.size)
  assert.equal(calls[0].effort,'enabled')
  assert.equal(store.prefs.models.local,primary)
  assert.deepEqual(history().selection,choice)
  assert.throws(()=>models.target(models.authorize(true),c,choice))
})

test('Failed model probes, changed catalog, changed endpoint and late results after revoke fail closed',async t=>{
  const {primary,other,models,grants,history,store,abort,catalog,host,c}=multiLocal(t)
  const list=()=>history().providers.find(p=>p.id==='local')?.models.map(m=>m.id)
  const probe=models.inspect
  models.inspect=async()=>{throw Error('unavailable')}
  await models.prepareLocal(grants,abort.signal)
  assert.deepEqual(list(),[primary])
  assert.throws(()=>models.target(grants,c,{provider:'local',model:other,effort:'none'}))
  models.inspect=probe
  catalog.epochs.local=1
  await models.prepareLocal(grants,abort.signal)
  assert.deepEqual(list(),[primary,other])
  catalog.epochs.local=2
  assert.deepEqual(list(),[primary])
  const original=store.prefs.localService
  store.change({localService:{...original,url:'http://127.0.0.1:51178'}})
  await models.prepareLocal(grants,abort.signal)
  assert.equal(list(),undefined)
  store.change({localService:original})
  const pending=models.prepareLocal(grants,abort.signal)
  host.stop()
  await pending
  assert(abort.signal.aborted)
  assert.deepEqual(models.menu(grants,c,false).providers.find(p=>p.id==='local').models.map(m=>m.id),[primary])
})

test('Closing a QR before scan leaves desktop jobs running, revocation stops only this phone',()=>{
  const stopped=[]
  const jobs={entries:new Map(['desktop','mine','other'].map((id,i)=>[id,{chat:{turns:[{companion:[undefined,'phone','tablet'][i]}]}}])),stop:id=>stopped.push(id)}
  const host=new CompanionHost({jobs})
  host.session={state:'scan'}
  host.stop()
  assert.deepEqual(stopped,[])
  host.session={confirmed:true,device:'phone'}
  host.stop()
  assert.deepEqual(stopped,['mine'])
})

test('A phone can begin in an empty project once, without navigating or consuming a desktop draft',async t=>{
  const {port,store,c,calls,done,history}=fixture(t)
  store.history.delete(c.id)
  store.change({chat:null})
  const base={device:'phone',project:port.project,v:1}
  const list=port.handle({...base,op:'thread.list'})
  assert(list.canCreate)
  assert.equal(list.total,0)
  const draft=port.handle({...base,op:'thread.draft'})
  assert.equal(draft.selection.provider,'local')
  assert.equal(draft.mode,'review')
  assert.equal(store.history.size,0)
  const request={...base,op:'thread.start',text:'第一条本地任务',selection:draft.selection,id:randomUUID(),revision:draft.revision}
  const receipt=await port.submit(request)
  await done()
  assert.ok(receipt.thread)
  assert.equal(history(receipt.thread).items[0].prompt,request.text)
  assert.deepEqual(await port.submit(request),{...receipt,duplicate:true})
  await assert.rejects(port.submit({...request,text:'替换'}))
  assert.equal(calls.length,1)
  assert.equal(calls[0].access,'ask')
  assert.equal(store.prefs.chat,null)
  assert.equal(store.history.size,1)
  assert.equal(store.get(receipt.thread).project,port.root)
})

test('Fresh requests are bound to grants, project, mode, device and a confirmed cloud selection',async t=>{
  const {port,store,calls,done,c}=fixture(t)
  const base={device:'phone',project:port.project,v:1}
  const draft=()=>port.handle({...base,op:'thread.draft'})
  const msg=()=>({...base,op:'thread.start',id:randomUUID(),text:'云端任务',selection:cloud,cloudConfirmed:true,revision:draft().revision})
  for(const bad of [{thread:c.id},{project:'other'},{device:'other'},{turn:'unknown'},{cloudConfirmed:false},{selection:{...cloud,model:'bogus'}}])
    await assert.rejects(port.submit({...msg(),...bad}))
  const stale=msg()
  store.change({mode:'read'})
  await assert.rejects(port.submit(stale))
  const receipt=await port.submit(msg())
  await done()
  assert.equal(store.get(receipt.thread).turns[0].mode,'read')
  assert.equal(calls.length,1)
  assert.equal(calls[0].effort,'max')
  assert.equal(store.prefs.chat,c.id)
  assert.equal(store.get(c.id).turns.length,1)
  port.control=false
  assert.throws(draft)
  await assert.rejects(port.submit({...stale,id:randomUUID()}))
})

test('Revoking the phone while unlocking a cloud credential cannot create a thread',async t=>{
  const {port,host,vault,store,calls}=fixture(t)
  const base={device:'phone',project:port.project,v:1}
  const draft=port.handle({...base,op:'thread.draft'})
  vault.key=async()=>{host.stop();return 'discard'}
  await assert.rejects(port.submit({...base,op:'thread.start',id:randomUUID(),revision:draft.revision,
    text:'do not start',selection:cloud,cloudConfirmed:true}))
  assert.equal(calls.length,0)
  assert.equal(store.history.size,1)
})

test('A saved GPT key is visible after a failed catalog check. No test requests, hidden keys or implicit grants',async t=>{
  const {models,catalog,store,grants,vault}=fixture(t)
  const view=catalog.view()
  view.saved.openai='stored'
  view.verified.openai=false
  view.catalog.openai={items:[],error:'offline',failedAt:1}
  catalog.view=()=>view
  store.prefs.models.openai='gpt-6.3-astra'
  let unlocked=0
  vault.key=async id=>{unlocked++;assert.equal(id,'openai');return 'fixture'}
  const gpt=models.connections().find(x=>x.id==='openai')
  assert(gpt?.selectable);assert(!gpt.verified)
  assert(!models.menu(grants,{turns:[]},false).providers.some(p=>p.id==='openai'))
  const all=models.authorize(true,models.connections().filter(x=>x.id!=='local'&&x.selectable).map(x=>x.token))
  const menu=models.menu(all,{turns:[]},false)
  const api=menu.providers.find(p=>p.id==='openai')
  assert.equal(api.models[0].id,'gpt-6.3-astra')
  assert.equal(api.unverified,true)
  assert.equal(unlocked,0)
  assert(!JSON.stringify(menu).includes('offline'))
  await models.unlock(all,'openai');assert.equal(unlocked,1)
  catalog.epochs.openai=1
  assert(!models.menu(all,{turns:[]},false).providers.some(p=>p.id==='openai'))
  await assert.rejects(models.unlock(all,'openai'))
  assert.equal(unlocked,1)
  view.saved.openai=false
  assert(!models.connections().some(p=>p.id==='openai'))
})
test('Phone connection picker tolerates cached lists, skips invalid model IDs and never invents an Ollama model',t=>{
  const {models,catalog,store}=fixture(t)
  const view=catalog.view()
  view.verified.local=false
  view.verified.relay=false
  view.verified.deepseek=false
  view.catalog.relay={items:[{id:'https://not-a-model.invalid'},{id:'not a model'}]}
  store.prefs.models.relay=''
  catalog.view=()=>view
  assert(!models.connections().some(r=>r.id==='local'))
  const relay=models.connections().find(r=>r.id==='relay')
  assert(relay&&!relay.selectable)
  assert.throws(()=>models.authorize(false,[relay.token]))
  const cached=models.connections().find(r=>r.id==='deepseek')
  assert(cached.selectable&&!cached.verified)
  const grant=models.authorize(false,[cached.token])
  assert.equal(models.menu(grant,{turns:[]},false).providers[0].models[0].id,'deepseek-v4-pro')
})

test('relay preference migrates an enrolled endpoint but never restores it over a confirmed automatic pairing',async()=>{
  const {preferredRelay,confirmedRelay}=await import('../src/mobile-preference.mjs')
  const old={mobileRelay:'https://private.example'}
  assert.equal(preferredRelay().custom,false)
  assert.equal(preferredRelay(old).custom,true)
  assert.equal(confirmedRelay({state:'pending',automatic:true},true),null)
  const after={...old,...confirmedRelay({state:'online',automatic:true,origin:'https://service.example'},true)}
  assert.deepEqual(preferredRelay(after),{address:old.mobileRelay,custom:false})
  const custom={state:'online',origin:old.mobileRelay,automatic:false}
  assert.deepEqual(preferredRelay(confirmedRelay(custom,true)),{address:old.mobileRelay,custom:true})
  assert.deepEqual(preferredRelay(confirmedRelay(custom,false)),{address:'',custom:false})
})

test('A phone check is a fresh read-only turn, never an exhausted desktop allowance',async t=>{
  const {startGoal,proceed,report}=await import('../src/goals.mjs')
  const checks=[]
  const {store,c,port,history,done,start}=fixture(t,ctx=>{
    checks.push({mode:ctx.mode,plan:ctx.plan,verify:ctx.goal?.verifyOnly,continuing:proceed(ctx.goal)})
    ctx.emit({type:'tool',tool:'Read',summary:'report.txt',callId:'read-report'})
    ctx.emit({type:'toolResult',callId:'read-report',text:'ok'})
  })
  const first=startGoal({text:'核对 report.txt',mode:'persistent',limit:0})
  for(let i=0;i<12;i++)assert(proceed(first))
  report(first,{state:'paused',evidence:'请检查报告。'})
  c.turns.at(-1).goal=first
  store.save(c)
  const before=structuredClone(first)
  const request=()=>{
    const menu=history()
    assert(menu.resume)
    const {device,v,project,thread,revision,turn,id}=start(menu.selection)
    return {op:'goal.resume',device,v,project,thread,revision,turn,id,goal:menu.resume.id}
  }
  const a=request()
  assert(port.handle(a).accepted)
  await done()
  assert(port.handle(a).accepted)
  const check=store.get(c.id).turns.at(-1)
  assert.notEqual(check.goal.id,first.id)
  assert.equal(check.goal.previous,first.id)
  assert.equal(check.goal.root,first.root)
  assert.deepEqual(first,before)
  assert.deepEqual(checks,[{mode:'read',plan:true,verify:true,continuing:false}])
  assert.equal(check.goal.state,'paused')
  assert.equal(check.goal.reason,'checked')
  assert.equal(check.goal.used,12)
  assert.equal(check.goal.allowance,0)
  const shown=history().items.at(-1).goal
  assert.equal(shown.reason,'checked')
  assert.equal(shown.count,12)
  assert.equal(shown.persistent,true)
  assert.equal(shown.verifyOnly,true)
  const second=request()
  assert(port.handle(second).accepted)
  await done()
  const tail=store.get(c.id).turns.at(-1)
  assert.equal(tail.goal.used,12)
  assert.equal(tail.goal.reason,'checked')
  assert.equal(tail.goal.previous,check.goal.id)
  assert.equal(checks.length,2)
})
test('A damaged legacy goal cannot silently start a new phone goal',t=>{
  const {c,store,history}=fixture(t)
  c.turns.at(-1).goal={text:'review',state:'paused',used:12,steps:[{evidence:'pending'}]}
  store.save(c)
  assert.equal(history().resume,null)
  c.turns.at(-1).goal.id='old-id'
  c.turns.at(-1).goal.used=-1
  store.save(c)
  assert.equal(history().resume,null)
})

test('phone home persists on the desktop, duplicate tab cannot fork it, authorized transfer keeps recent text only', async t=>{
  const {port,store,history,done,start,c}=fixture(t)
  const base={v:1,project:port.project,device:port.device}
  const list=()=>port.handle({...base,op:'thread.list'})
  assert(list().phoneHome.fresh)
  const draft=port.handle({...base,op:'thread.draft'})
  const req={...base,op:'thread.start',phoneHome:true,id:randomUUID(),text:'我的读书笔记',kind:'chat',revision:draft.revision,selection:draft.selection}
  const {thread}=await port.submit(req);await done()
  assert.equal(list().phoneHome.id,thread)
  assert.equal(list().phoneHome.title,'手机端')
  assert.equal(store.prefs.chat,c.id)
  await assert.rejects(port.submit({...req,id:randomUUID()}))
  const prior=store.get(thread)
  prior.turns[0].items=[{kind:'text',content:'同一份概要'},{kind:'tool',content:'private-tool-data'}]
  store.save(prior)
  const selected=history(thread).selection
  store.select('deepseek',cloud.model)
  const view=history(thread)
  assert.equal(view.computer.provider,'deepseek')
  assert.deepEqual(view.selection,selected)
  const switching={...start(cloud,thread),kind:'chat',handoff:true}
  await assert.rejects(port.submit({...switching,cloudConfirmed:false}))
  const next=await port.submit({...switching,id:randomUUID()});await done()
  assert.notEqual(next.thread,thread)
  assert.equal(store.get(thread).turns.length,1)
  assert.equal(list().phoneHome.id,next.thread)
  const text=JSON.stringify(store.get(next.thread))
  assert(text.includes('同一份概要')&&!text.includes('private-tool-data'))
  assert.equal(store.get(next.thread).turns[0].sourceProvider,'local')
  assert.equal(store.get(next.thread).turns[0].companion,undefined)
})

test('an untrusted phone cannot grant itself auto-write or make a silent search',async t=>{
  const {port,start,history,done,calls,store,c}=fixture(t)
  const req=start(history().selection)
  const submit=args=>port.submit({...req,...args,id:randomUUID()})
  assert.deepEqual(history().phone.policy.choices,['read','ask'])
  await assert.rejects(submit({kind:'work',permission:'auto',permissionConfirmed:true}))
  await assert.rejects(submit({kind:'search'}))
  await assert.rejects(submit({kind:'search',searchConfirmed:true,text:'a'.repeat(201)}))
  await assert.rejects(submit({kind:'work',phoneHome:true}))
  port.trustedPhone=true
  req.revision=history().revision
  await assert.rejects(submit({kind:'work',permission:'assist'}))
  assert.equal(calls.length,0)
  await submit({kind:'work',permission:'auto',permissionConfirmed:true})
  await done()
  assert.equal(history().phone.policy.current,'auto')
  const active=store.get(c.id)
  active.options={...active.options,mode:'read'}
  store.save(active)
  assert.deepEqual(history().phone.policy.choices,['read'])
  await assert.rejects(port.submit({...start(history().selection),kind:'work',permission:'auto',permissionConfirmed:true}))
})

test('phone file approvals are scoped to the granted document and revoked when access is lowered',{timeout:6000},async t=>{
  const answers=[]
  const {port,history,start,done,c,jobs}=fixture(t,async ctx=>{
    const q={callId:randomUUID(),tool:'Write',summary:ctx.prompt,patch:{before:null,after:'ok'}}
    answers.push(await ctx.ask(q,ctx.controller.signal))
  })
  port.trustedPhone=true
  async function work(file,permission,answer){
    const choice=history().selection
    await port.submit({...start(choice),kind:'work',text:file,permission,permissionConfirmed:true})
    const v=history(),q=v.approval
    if(answer!==undefined){
      assert.equal(q?.file,file)
      assert.equal(q.remember,true)
      const response={op:'approval.respond',device:port.device,v:1,thread:c.id,project:port.project,
        turn:v.turn,revision:v.revision,call:q.call,token:q.token,id:randomUUID(),yes:answer,remember:answer}
      await port.submit(response)
      await assert.rejects(port.submit({...response,id:randomUUID()}))
    }else assert.equal(q,null)
    await done()
  }
  await work('safe.txt','ask',true)
  await work('safe.txt','ask')
  await work('other.txt','ask',false)
  await work('third.txt','assist')
  assert.equal(jobs.phoneFiles.size,1)
  jobs.clearPhoneGrants(undefined,c.id)
  await work('safe.txt','ask',false)
  assert.deepEqual(answers,[true,true,false,true,false])
})

test('phone-only chat remembers its own successful text, excludes workspace notes, and obeys pause',async t=>{
  const notes=[]
  const {port,history,start,done,c,store}=fixture(t,ctx=>{
    notes.push(ctx.phoneNotes)
    ctx.emit({type:'text',part:'reply',delta:'计划于周三复习'})
  })
  async function ask(text){
    await port.submit({...start(history().selection),kind:'chat',text})
    await done()
  }
  await ask('我在学德语口语')
  await ask('上次的计划是什么')
  assert.match(notes[1],/德语/)
  assert.doesNotMatch(notes[1],/prior-local-text/)
  assert.equal(store.get(c.id).notes[0].shared,'')
  store.change({autoNotes:false})
  await ask('下一步')
  assert.equal(notes[2],'')
})
