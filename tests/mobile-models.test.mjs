import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {randomUUID} from 'node:crypto'
import {MobileModels} from '../src/mobile-models.mjs'
import {localContextKey} from '../src/local-profile.mjs'
import {Store} from '../src/store.mjs'
import {finishFixture} from './fixture-finished.mjs'
import {Scheduler} from '../src/jobs.mjs'
import {CompanionHost} from '../src/companion-host.mjs'
import {TaskLedger,digest} from '../src/task-ledger.mjs'
import {scopeEntry,bindPorts} from '../src/companion-scope.mjs'
import {TaskPort} from '../src/task-port.mjs'

function fixture(t,onRun,goal){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'model-port-'))
  const root=path.join(dir,'work'),loose=path.join(dir,'sandbox')
  fs.mkdirSync(root);fs.mkdirSync(loose)
  const store=new Store(path.join(dir,'data'),loose)
  const model='qwen3.5:4b',device='phone',relay='https://test.example/v1'
  store.project(root)
  store.select('local',model,{url:'http://127.0.0.1:11434',kind:'ollama',model,context:16384})
  store.change({relay,mode:'review',access:'ask',effort:{['local/'+model]:'none'}})
  const c=store.begin('prior-local-text',[],{localService:store.prefs.localService,effort:'none',...(goal?{goal}:{})})
  finishFixture(c.turns[0]);store.save(c)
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
  // Older mobile chat turns can retain their desktop review preference.
  // That preference never gave this read-only conversation file tools.
  const prior=store.get(c.id)
  prior.turns.at(-1).mode='review'
  store.save(prior)
  assert.equal(history().items.at(-1).mode,'read')
  assert(!history().items.at(-1).writeScope)
  prior.turns.at(-1).mode='read'
  store.save(prior)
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
  const first=startGoal({text:'核对 report.txt',mode:'persistent',limit:0})
  for(let i=0;i<12;i++)assert(proceed(first))
  report(first,{state:'paused',evidence:'请检查报告。'})
  const checks=[]
  const {store,c,port,history,done,start}=fixture(t,ctx=>{
    checks.push({mode:ctx.mode,plan:ctx.plan,verify:ctx.goal?.verifyOnly,continuing:proceed(ctx.goal)})
    ctx.emit({type:'tool',tool:'Read',summary:'report.txt',callId:'read-report'})
    ctx.emit({type:'toolResult',callId:'read-report',text:'ok'})
  },first)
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

test('the paired desktop chooses the public route afresh for chat, with legacy self-questions kept local',async t=>{
  const actual=[]
  const {port,start,history,done,store,c}=fixture(t,ctx=>actual.push(ctx))
  assert.equal(history().phone.autoLookup,1)
  for(const [text,params,search] of [
    ['你能做啥呀',{kind:'search',searchConfirmed:true},false],
    ['你能做啥呀',{lookup:'auto'},false],
    ['上海天气',{lookup:'auto'},true],
    ['谢谢',{lookup:'auto'},false],
    ['今天上海什么温度',{lookup:'auto'},true],
    ['今天上海什么温度',{},false],
    ['别联网，今天上海天气',{lookup:'auto'},false]]){
    await port.submit({...start(history().selection),kind:'chat',text,...params});await done()
    const t=store.get(c.id).turns.at(-1)
    assert.equal(t.prompt,text)
    assert.equal(!!t.chatSearch,search,text)
    assert.equal(!!actual.at(-1).chatSearch,search,text)
    assert.equal(actual.at(-1).chatOnly,true)
    assert.equal(actual.at(-1).mode,'read')
  }
  for(const patch of [{kind:'work'},{kind:'search',searchConfirmed:true},{upload:'abc'},{lookup:true}]){
    await assert.rejects(port.submit({...start(history().selection),kind:'chat',lookup:'auto',...patch}))
  }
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

function heldQueue(t){
  const started=[],gates=[]
  let unblocked=false
  const fixtureData=fixture(t,async ctx=>{
    started.push(ctx.prompt)
    if(!unblocked)await new Promise(resolve=>{
      gates.push(resolve)
      ctx.controller.signal.addEventListener('abort',resolve,{once:true})
    })
  })
  const {jobs,c,store,host,port:old}=fixtureData,s=host.session
  store.ledger=old.ledger
  host.data=path.dirname(store.file)
  host.start=(...args)=>host.models.start(jobs,...args)
  s.entries=[scopeEntry(store,c.project)]
  s.control=true;s.mode='review'
  bindPorts(host,s)
  const port=s.port,thread=c.id,project=port.project
  const address={v:1,device:s.device,thread,project}
  const request=(op,fields={})=>({...address,id:randomUUID(),op,...fields})
  const read=()=>port.handle(request('thread.history'))
  const send=(op,fields={})=>{
    const {turn,revision}=read()
    return request(op,{turn,revision,...fields})
  }
  const act=a=>host.dispatch(s,a)
  const begin=(text='first',kind='chat')=>act(send('turn.start',{text,selection:read().selection,kind}))
  const draft=()=>act(request('draft.get'))
  const stop=async()=>{
    const e=jobs.get(thread),q=send('turn.interrupt')
    await act(q);await e.job.done
    return q
  }
  const complete=async()=>{
    unblocked=true;gates.forEach(f=>f())
    for(let i=0;i<8&&jobs.get(thread);i++)await jobs.get(thread).job.done
    assert(!jobs.get(thread))
  }
  return {...fixtureData,started,s,port,read,send,act,begin,draft,stop,complete,request,entry:()=>jobs.get(thread)}
}

for(const outcome of ['stop','finish','waiting','switched'])test('desktop sees idle phone inserts returned ahead of existing rows on '+outcome,async t=>{
  const {store,jobs,c,begin,read,act,send,stop,complete,started,entry}=heldQueue(t)
  const block=outcome==='waiting'
  let other
  if(block){
    store.prefs.parallel=1
    other=store.begin('blocker',[],{effort:'none',localService:store.prefs.localService},
      {project:c.project,provider:'local',models:store.prefs.models,mode:'read'})
    jobs.enqueue(other)
  }
  try{
    await begin()
    assert.equal(!!entry().job,!block)
    await act(send('turn.queue',{text:'first'}))
    await act(send('turn.queue',{text:'second'}))
    const ids=read().queueItems.map(r=>r.id)
    await act(send('turn.steer',{text:'unconsumed'}))
    if(outcome==='switched')store.prefs.chat=null
    else assert.equal(store.prefs.chat,c.id)
    // Capture exactly what the main window can read on each refresh. The
    // transport's first stop response can precede the final job checkpoint.
    const rendered=[]
    jobs.send=event=>{
      if(event.type!=='reload')return
      const selected=store.prefs.chat
      if(selected!==c.id){rendered.push('unrelated');return}
      const current=jobs.get(selected)?.chat||store.get(selected)
      rendered.push({paused:current.paused,rows:current.followups.map(row=>row.text)})
    }
    if(outcome==='finish')await complete()
    else if(block)await act(send('turn.interrupt'))
    else await stop()
    const rows=['unconsumed','first','second']
    const saved=store.get(c.id)
    assert(saved.paused)
    assert.deepEqual(saved.followups.map(row=>row.text),rows)
    assert.deepEqual(saved.followups.slice(1).map(row=>row.id),ids)
    assert.deepEqual(started,[block?'blocker':'first'])
    assert.deepEqual(rendered,outcome==='switched'?[]:[{paused:true,rows}])
  }finally{
    if(block)await jobs.stopAll()
  }
})

for(const count of [0,1,2])test('phone stop permits a fresh same-thread turn, keeps '+count+' queued messages paused and fences late stops',async t=>{
  const {started,read,send,act,begin,stop,complete,entry}=heldQueue(t)
  await begin()
  for(let i=0;i<count;i++)await act(send('turn.queue',{text:'item '+i}))
  const late=send('turn.interrupt'),old=await stop()
  assert(read().canStart)
  assert.equal(read().queuePaused,!!count)
  assert.equal(read().queueItems.length,count)
  await begin('new')
  assert((await act(old)).duplicate)
  await assert.rejects(act(late))
  assert(!entry().job.controller.signal.aborted)
  await complete()
  assert.deepEqual(started,['first','new'])
  const info=read()
  assert.equal(info.canResumeQueue,!!count)
  if(count){
    const resume=send('turn.start',{resumeQueue:info.queueItems[0].id,kind:info.queueKind,selection:info.queueSelection})
    await assert.rejects(act({...resume,kind:'work',id:randomUUID()}))
    await assert.rejects(act({...resume,selection:{...info.queueSelection,effort:'enabled'},id:randomUUID()}))
    await act(resume);await complete()
    assert.deepEqual(started,['first','new',...Array.from({length:count},(_,i)=>'item '+i)])
    assert.equal(read().queueItems.length,0)
    assert((await act(resume)).duplicate)
  }
})

test('each queued chat keeps its own search preference across pause and explicit resume',async t=>{
  const {store,c,act,begin,send,read,stop,complete,started}=heldQueue(t)
  await begin('普通问题')
  await act(send('turn.queue',{text:'上海今天天气',lookup:'auto'}))
  await act(send('turn.queue',{text:'你能做啥呀',lookup:'auto'}))
  await act(send('turn.queue',{text:'上海今天天气'}))
  await stop()
  assert.deepEqual(started,['普通问题'])
  const state=read()
  assert.equal(state.queueItems.length,3)
  await act(send('turn.start',{resumeQueue:state.queueItems[0].id,kind:state.queueKind,selection:state.queueSelection}))
  await complete()
  const turns=store.get(c.id).turns.slice(-3)
  assert.deepEqual(started,['普通问题','上海今天天气','你能做啥呀','上海今天天气'])
  assert.deepEqual(turns.map(t=>[t.chatOnly,t.lookup,!!t.chatSearch]),[[true,'auto',true],[true,'auto',false],[true,undefined,false]])
})

test('a queue recall appends the full original to the confirmed draft once, including across reconnect and a lost reply',async t=>{
  const {read,send,act,begin,draft,complete,request}=heldQueue(t)
  const text='批次'.repeat(200)+'尾段'
  await begin()
  for(const s of ['一',text,'三'])await act(send('turn.queue',{text:s}))
  const queueId=read().queueItems[1].id
  assert.equal(read().queueItems[1].length,text.length)
  const stale=send('turn.recall',{queueId,draftRevision:(await draft()).revision})
  await act(request('draft.put',{revision:(await draft()).revision,text:'未发送'}))
  await assert.rejects(act(stale))
  assert.equal(read().queueItems.length,3)
  const recover=send('turn.recall',{queueId,draftRevision:(await draft()).revision})
  await act(recover)
  assert.deepEqual(read().queue,['一','三'])
  assert.equal((await draft()).text,'未发送\n'+text)
  assert((await act(request('operation.status',{id:recover.id}))).accepted)
  assert((await act(recover)).duplicate)
  await assert.rejects(act({...recover,id:randomUUID()}))
  assert.equal((await draft()).text,'未发送\n'+text)
  await complete()
})

test('phone queue privacy follows recall, resume and same-text draft edits, not the next message',async t=>{
  const {read,send,act,begin,request,stop,complete,store,c}=heldQueue(t)
  assert(read().phone.omitMemory)
  await begin()
  await act(send('turn.queue',{text:'手机合成夜色',omitMemory:true}))
  await act(send('turn.queue',{text:'手机合成星光',omitMemory:true}))
  assert(read().queueItems.every(x=>x.omitMemory))
  const draft=await act(request('draft.put',{revision:'empty',text:'合成试验'}))
  const recall=send('turn.recall',{queueId:read().queueItems[0].id,draftRevision:draft.revision})
  await act(recall)
  assert((await act(recall)).duplicate)
  await assert.rejects(act(request('draft.get')))
  const restored=await act(request('draft.get',{privacyAware:true}))
  assert(restored.omitMemory)
  assert.equal(restored.text,'合成试验\n手机合成夜色')
  await assert.rejects(act(send('turn.queue',{text:restored.text})),/草稿/)
  const next=await act(request('draft.put',{revision:restored.revision,text:restored.text,privacyAware:true,omitMemory:false}))
  assert.notEqual(next.revision,restored.revision)
  assert(!next.omitMemory)
  await stop()
  const state=read()
  await act(send('turn.start',{resumeQueue:state.queueItems[0].id,kind:state.queueKind,selection:state.queueSelection}))
  await complete()
  assert(read().items.at(-1).omitMemory)
  assert(!store.get(c.id).notes?.length)
  await begin('正常消息')
  await complete()
  assert(!read().items.at(-1).omitMemory)
  assert(store.get(c.id).notes[0].local.includes('正常消息'))
})

test('private chat turns are displayed but never handed off or injected into the next chat request',async t=>{
  const {port,history,start,done,c,store}=fixture(t)
  await port.submit({...start(history().selection),kind:'chat',text:'月影代号',omitMemory:true})
  await done()
  assert(history().items.at(-1).omitMemory)
  assert(!store.get(c.id).notes?.length)
  await port.submit({...start(cloud),kind:'chat',text:'现在开始',handoff:true})
  await done()
  const id=[...store.history.keys()].find(id=>id!==c.id)
  assert(id)
  assert(!JSON.stringify(store.get(id)).includes('月影代号'))
})

test('no implicit permission denial via phone steer or promote, and a pending queue cannot be stolen',async t=>{
  const {port,entry,send,act,read,begin,stop,started}=heldQueue(t)
  await begin('work','work')
  await act(send('turn.queue',{text:'pending'}))
  const id=read().queueItems[0].id
  let answered=false
  const job=entry().job
  job.pending.set('approval',{question:{tool:'Write',callId:'approval'},answer:()=>{answered=true;job.pending.delete('approval')}})
  assert(!read().canSteer&&!read().queueItems[0].canPromote)
  for(const a of [send('turn.promote',{queueId:id}),send('turn.steer',{text:'late'})])await assert.rejects(act(a))
  assert(!answered)
  job.pending.clear()
  const item=entry().chat.followups[0],owner=item.device
  item.device='other'
  assert(!read().queueItems[0].canRecall)
  await assert.rejects(act(send('turn.recall',{queueId:id,draftRevision:'empty'})))
  await assert.rejects(act(send('turn.promote',{queueId:id})))
  item.device=owner
  const q=send('turn.promote',{queueId:id})
  await act(q)
  assert((await act(q)).duplicate)
  assert.equal(entry().chat.turns.at(-1).inserts.length,1)
  assert.equal(read().queueItems.length,0)
  await stop()
  assert.equal(read().queueItems[0].id,id)
  assert.deepEqual(started,['work'])
  port.control=false
  await assert.rejects(act(send('turn.recall',{queueId:id,draftRevision:'empty'})))
})

test('full draft, or a failed queue save, cannot remove a queued item or replace an existing draft',async t=>{
  const {read,send,act,begin,draft,request,store,stop}=heldQueue(t)
  await begin()
  await act(send('turn.queue',{text:'added'}))
  const queueId=read().queueItems[0].id
  for(const text of ['句'.repeat(3998),'draft']){
    await act(request('draft.put',{revision:(await draft()).revision,text}))
    const save=store.save
    if(text==='draft')store.save=()=>{throw Error('disk full')}
    try{await assert.rejects(act(send('turn.recall',{queueId,draftRevision:(await draft()).revision})))}
    finally{store.save=save}
    assert.equal((await draft()).text,text)
    assert.equal(read().queueItems[0].id,queueId)
  }
  await stop()
})

test('a stopped phone approval cannot authorize the next turn, even after an attachment and effort change',async t=>{
  const requests=[],answers=[]
  const {c,port,history,start,done,store}=fixture(t,async ctx=>{
    requests.push([ctx.prompt,ctx.effort,ctx.mediaInput])
    if(requests.length===1){
      const q={callId:randomUUID(),tool:'Write',summary:'before.txt',patch:{before:null,after:'pending'}}
      answers.push(await ctx.ask(q,ctx.controller.signal))
    }
  })
  const first={...start(history().selection),kind:'work',text:'first'}
  await port.submit(first)
  const {approval,turn,revision}=history()
  assert(approval)
  const address={v:1,thread:c.id,project:port.project,device:port.device,turn,revision}
  const delayed={...address,op:'approval.respond',id:randomUUID(),call:approval.call,token:approval.token,yes:true}
  await port.submit({...address,op:'turn.interrupt',id:randomUUID()})
  await done()
  assert(!answers.includes(true))
  assert(history().canStart)
  assert(!history().approval)
  const next={...start({...history().selection,effort:'enabled'}),kind:'chat',text:'second'}
  const note=Buffer.from('此次新消息的附件')
  const part={...next,op:'attachment.add',kind:'text',index:0,name:'新说明.md',bytes:note.length,chunk:note.toString('base64')}
  const {upload}=await port.submit(part)
  await assert.rejects(port.submit(delayed))
  await port.submit({...next,upload})
  await done()
  await assert.rejects(port.submit({...delayed,id:randomUUID()}))
  assert.equal(requests.length,2)
  assert.deepEqual(requests[1],['second','enabled',[{name:part.name,text:note.toString()}]])
  assert.equal(store.get(c.id).turns.at(-1).status,'done')
  assert.notEqual(history().turn,turn)
})

test('a paused personal queue neither blocks the next attachment nor runs it under a different device',async t=>{
  const {read,send,act,begin,stop,complete,started,s}=heldQueue(t)
  await begin()
  await act(send('turn.queue',{text:'queue original'}))
  await stop()
  const row=read().queueItems[0]
  const next=send('turn.start',{selection:read().selection,kind:'chat',text:'attached'})
  const part={...next,op:'attachment.add',kind:'text',index:0,name:'notes.txt',bytes:3,chunk:'YWJj'}
  const {upload}=await act(part)
  await assert.rejects(act({...next,upload,device:'another'}))
  await act({...next,upload})
  await complete()
  assert.deepEqual(started,['first','attached'])
  const info=read()
  assert.equal(info.queueItems[0].id,row.id)
  assert(info.queuePaused)
  const resume=send('turn.start',{resumeQueue:row.id,selection:info.queueSelection,kind:info.queueKind})
  s.confirmed=false
  await assert.rejects(act(resume))
  assert.throws(()=>read())
  assert.deepEqual(started,['first','attached'])
})

for(const exit of ['stop','restart'])test('unsent phone inserts survive '+exit+' before the worker acquires a slot',async t=>{
  const {store,read,begin,send,act,c,jobs,entry,started}=heldQueue(t)
  // Occupy the only slot with an independent task.
  store.prefs.parallel=1
  const blocker=store.begin('other',[],{effort:'none',localService:store.prefs.localService},
    {project:c.project,provider:'local',models:store.prefs.models,mode:'read'})
  jobs.enqueue(blocker)
  try{
    await begin()
    assert(!entry().job)
    await act(send('turn.queue',{text:'first'}))
    await act(send('turn.queue',{text:'second'}))
    const id=read().queueItems[1].id
    await act(send('turn.steer',{text:'inserted'}))
    await act(send('turn.promote',{queueId:id}))
    if(exit==='stop')await act(send('turn.interrupt'))
    const fresh=new Store(path.dirname(store.file),store.prefs.project)
    const saved=fresh.get(c.id)
    assert.equal(saved.turns.at(-1).status,'stopped')
    assert.deepEqual(saved.followups.map(x=>x.text),['inserted','second','first'])
    assert(saved.paused)
    assert.equal(saved.followups[1].id,id)
    assert.deepEqual(saved.followups.map(r=>!!r.unusedInsert),[true,true,false])
    if(exit==='stop')assert.deepEqual(read().queueItems.map(r=>r.recovery),['unused','unused',undefined])
    assert(!saved.turns.at(-1).inserts?.length)
    assert.deepEqual(started,['other'])
    if(exit==='stop'){
      assert(read().canStart)
      assert(read().queueItems.every(i=>i.canRecall))
    }
  }finally{await jobs.stopAll()}
})

test('failed persistence cannot enqueue, promote or run a rejected phone instruction',async t=>{
  const {read,store,act,send,begin,entry,stop}=heldQueue(t)
  await begin()
  await act(send('turn.queue',{text:'preserved'}))
  const queueId=read().queueItems[0].id
  const save=store.save
  try{
    for(const [op,data] of [['turn.queue',{text:'never'}],['turn.steer',{text:'never'}],['turn.promote',{queueId}]]){
      const action=send(op,data)
      store.save=()=>{throw Error('disk full')}
      await assert.rejects(act(action))
      store.save=save
      assert.deepEqual(read().queue,['preserved'])
      assert.equal(read().queueItems[0].id,queueId)
      assert(!entry().chat.turns.at(-1).inserts?.length)
    }
  }finally{store.save=save;await stop()}
})

test('after a hard restart uncertain inserts are available for review but never replayable',async t=>{
  const {store,act,send,begin,c,stop}=heldQueue(t)
  await begin()
  try{
    await act(send('turn.steer',{text:'review after restart'}))
    const fresh=new Store(path.dirname(store.file),store.prefs.project)
    const item=fresh.get(c.id).followups[0]
    assert(item.review&&!item.route)
    const {queueState}=await import('../src/phone-queue.mjs')
    const recovered=fresh.get(c.id)
    const p={device:item.device,control:true,recall:()=>true}
    const view=queueState(p,recovered,null,null)
    assert.equal(view.queueItems[0].recovery,'uncertain')
    assert.equal(view.queueItems[0].canPromote,false)
    assert(!view.canResumeQueue)
    assert(!queueState({...p,device:'someone-else'},recovered,null,null).queueItems[0].recovery)
    assert.equal(item.text,'review after restart')
  }finally{await stop()}
})

test('revocation while running pauses the queue, revokes remembered grants and isolates a newly paired phone',async t=>{
  const {c,store,host,jobs,s,port,send,act,entry,read,request,started}=heldQueue(t)
  port.trustedPhone=true
  const selection=read().selection
  await act(send('turn.start',{kind:'work',permission:'ask',selection,text:'work'}))
  assert.equal(read().phone.policy.running,'ask')
  const live=entry(),chat=live.chat,turn=chat.turns.at(-1)
  const question={callId:'q',tool:'Write',summary:'sample.txt',patch:{before:null,after:'ok'}}
  jobs.allowPhoneFile(chat,turn,question)
  assert(jobs.approvedPhoneFile(chat,turn,question))
  assert(!jobs.approvedPhoneFile(chat,{...turn,model:'unapproved'},question))
  assert(!jobs.approvedPhoneFile(chat,{...turn,companion:'different'},question))
  await act(send('turn.queue',{text:'private queue'}))
  const qid=read().queueItems[0].id,late=send('turn.promote',{queueId:qid})
  host.stop()
  await live.job.done
  assert.equal(jobs.phoneFiles.size,0)
  assert.equal(store.get(c.id).turns.at(-1).status,'stopped')
  assert.throws(read)
  await assert.rejects(act(late))
  const other=host.session={...s,device:'different',trustedPhone:false}
  bindPorts(host,other)
  const next=other.port.handle({...request('thread.history'),device:other.device})
  assert(next.queuePaused&&!next.canStart&&!next.canResumeQueue&&!next.queueItems[0].canRecall)
  assert(!next.queueItems[0].text.includes('private queue'))
  assert.deepEqual(next.phone.policy.choices,['read','ask'])
  const fake={...late,device:other.device,revision:next.revision,op:'turn.recall',draftRevision:'empty'}
  await assert.rejects(host.dispatch(other,fake))
  assert.equal(store.get(c.id).followups[0].id,qid)
  assert.deepEqual(started,['work'])
})


test('one automatic phone inbox across provider changes, reopening and privacy boundaries',async t=>{
  const contexts=[]
  const {store,port,start,done,c,history,calls}=fixture(t,ctx=>contexts.push(ctx))
  const base={v:1,project:port.project,device:port.device}
  const draft=port.handle({...base,op:'thread.draft'}),local=draft.selection
  assert.equal(draft.phone.automatic,1)
  const first={...base,id:randomUUID(),selection:local,revision:draft.revision,op:'thread.start',phoneHome:true,kind:'auto',text:'介绍一下什么是椴树'}
  const {thread}=await port.submit(first);await done()
  assert.notEqual(thread,c.id)
  assert.equal(history(thread).phone.home,true)
  const prior=store.get(thread)
  prior.turns[0].items=[{kind:'text',content:'椴树的特征'},{kind:'tool',content:'private test material'}]
  store.save(prior)
  const dispatch=async (choice,text,extra={})=>{
    const req={...start(choice,thread),kind:'auto',text,carryText:true,...extra}
    const ack=await port.submit(req);await done()
    assert(ack.accepted)
    assert(!ack.thread||ack.thread===thread)
    assert.equal(port.handle({...base,op:'thread.list'}).phoneHome.id,thread)
    const size=store.get(thread).turns.length
    assert.equal(size,calls.length)
    assert((await port.submit(req)).accepted)
    assert.equal(store.get(thread).turns.length,size)
  }
  await assert.rejects(port.submit({...start(cloud,thread,false),kind:'auto'}))
  await dispatch(cloud,'解释刚才那棵树')
  assert.deepEqual(history(thread).selection,cloud)
  assert.equal(calls.at(-1).provider,cloud.provider)
  assert.equal(contexts.at(-1).turns[0].items[0].content,'椴树的特征')
  assert(!JSON.stringify(contexts.at(-1).turns).includes('private test material'))
  await dispatch(cloud,'一条永远不进入交接的话',{omitMemory:true})
  await dispatch(local,'上海今天的天气怎么样')
  assert.equal(contexts.at(-1).lookup,'auto')
  assert.equal(contexts.at(-1).chatOnly,true)
  assert(!JSON.stringify(contexts.at(-1).turns).includes('永远不进入'))
  await dispatch(local,'只读取项目目录里的验收.txt，告诉我第一行')
  assert(!contexts.at(-1).chatOnly)
  assert.equal(contexts.at(-1).mode,'read')
  await dispatch(cloud,'Please only read the file report.md and summarize it')
  assert(!contexts.at(-1).chatOnly)
  assert.equal(contexts.at(-1).mode,'read')
  await dispatch(local,'别改动，帮我只看一下项目里的文件')
  assert(!contexts.at(-1).chatOnly)
  assert.equal(contexts.at(-1).mode,'read')
  await dispatch(cloud,'Show the folders in my project. Do not modify them.')
  assert(!contexts.at(-1).chatOnly)
  assert.equal(contexts.at(-1).mode,'read')
  await dispatch(local,'列出来项目里的文档，不要打开项目里的文件')
  assert.equal(contexts.at(-1).chatOnly,true)
  await dispatch(local,'不要读取文件，告诉我怎样做表格')
  assert.equal(contexts.at(-1).chatOnly,true)
  await dispatch(cloud,'每天早上 8 点，在本对话发当天上海天气')
  assert(!contexts.at(-1).chatOnly)
  assert.equal(contexts.at(-1).mode,'review')
  assert.equal(store.history.size,2)
  assert.equal(store.prefs.chat,c.id)
  assert.equal(store.get(thread).turns[0].items[1].content,'private test material')
  const last=history(thread).items.at(-1)
  assert.equal(last.receipt.provider,cloud.provider)
  store.open(thread)
  assert.equal(store.prefs.provider,local.provider)
  assert.equal(store.prefs.models.local,local.model)
  assert.equal(store.get(thread).title,'手机端')
  await assert.rejects(port.submit({...start(cloud,c.id),kind:'auto'}))
})

test('automatic mobile selection honors phone and PC read-only grants, no invented approval',async t=>{
  const ctx=[]
  const {store,port,start,history,c,done}=fixture(t,q=>ctx.push(q))
  const send=extra=>port.submit({...start(history().selection),text:'给我在项目里创建 a.txt',kind:'auto',...extra})
  await assert.rejects(send({permission:'auto'}))
  await assert.rejects(send({permission:'ask',permissionConfirmed:true}))
  await send({permission:'read'});await done()
  assert.equal(ctx.at(-1).mode,'read')
  assert(!ctx.at(-1).chatOnly)
  port.trustedPhone=true
  await send({permission:'auto'});await done()
  assert.equal(ctx.at(-1).phoneAccess,'auto')
  assert.equal(history().items.at(-1).writeScope,'auto')
  assert(!ctx.at(-1).allowFull())
  const root=store.get(c.id)
  root.options.mode='read';store.save(root)
  await assert.rejects(send({permission:'auto'}))
  await send({});await done()
  assert.equal(ctx.at(-1).mode,'read')
})


test('a paused inbox queue stays in its thread and cannot inherit another phone’s choice or wider grant',async t=>{
  const {started,read,send,act,c,store,host,s,stop,complete}=heldQueue(t)
  c.phoneHome=Date.now();store.save(c)
  const local=read().selection
  assert.equal(local.provider,'local')
  await act(send('turn.start',{selection:cloud,sendWith:cloud,kind:'auto',text:'你好',permission:'read',publicLookup:false}))
  await act(send('turn.queue',{sendWith:cloud,text:'写入笔记.md'}))
  await act(send('turn.queue',{sendWith:cloud,text:'上海今天天气'}))
  const late=await stop()
  let info=read()
  assert.equal(info.queueKind,'auto')
  assert.equal(info.queuePermission,'read')
  assert.deepEqual(info.queueSelection,cloud)
  assert.deepEqual(host.models.menu(s.grants,store.get(c.id),false,'other-phone').selection,local)
  await act(send('turn.start',{selection:local,kind:'auto',text:'临时问题'}));await complete()
  info=read()
  const resume=permission=>send('turn.start',{kind:info.queueKind,selection:info.queueSelection,sendWith:cloud,permission,resumeQueue:info.queueItems[0].id})
  await assert.rejects(act(resume('ask')))
  assert.equal(read().queueItems.length,2)
  const request=resume('read')
  await act(request);await complete()
  assert((await act(late)).duplicate)
  assert((await act(request)).duplicate)
  assert.equal(store.history.size,1)
  assert.deepEqual(started,['你好','临时问题','写入笔记.md','上海今天天气'])
  const [w,q]=store.get(c.id).turns.slice(-2)
  assert.equal(w.sourceProvider,cloud.provider)
  assert.equal(w.mode,'read')
  assert.equal(w.chatOnly,false)
  assert.equal(q.sourceProvider,cloud.provider)
  assert(q.chatOnly&&q.disableLookup&&!q.lookup)
  assert.equal(read().queueItems.length,0)
})


test('scheduled turns cannot downgrade the inbox or lend their write permission to a phone',async()=>{
  const {mobileMode,phonePolicy}=await import('../src/phone-policy.mjs')
  const previous={mobileWorkMode:'review',mode:'read',companion:'one',chatOnly:true,phoneAuto:1,phoneTrusted:true,phoneAccess:'assist'}
  const weather={timer:'rain',mode:'read',weatherCity:'上海'}
  const write={timer:'daily',mode:'review',phoneGrant:true}
  const c={phoneHome:3,turns:[previous,weather]}
  assert.equal(mobileMode(c),'review')
  assert.equal(phonePolicy(c,true,'one').current,'assist')
  assert.equal(phonePolicy(c,false,'two').current,'ask')
  c.options={mode:'read'}
  assert.equal(phonePolicy(c,true,'one').current,'read')
  delete c.options
  c.turns=[{mode:'read'},write]
  assert.deepEqual(phonePolicy(c,true,'one').choices,['read'])
  c.turns=[write]
  assert.equal(mobileMode(c),'read')
})


test('inspect-only wording narrows a queued phone turn, never turns the following request into read-only',async t=>{
  const {read,send,act,c,store,complete,started}=heldQueue(t)
  c.phoneHome=Date.now();store.save(c)
  const selection=read().selection
  await act(send('turn.start',{selection,kind:'auto',text:'请先打个招呼',permission:'ask'}))
  const lines=['只读取项目里的日记.txt，告诉我末行','看看项目里有啥，不用写入','在项目里写个回复.md']
  for(const text of lines)await act(send('turn.queue',{text}))
  await complete()
  assert.deepEqual(started.slice(1),lines)
  const [readOnly,inspect,write]=store.get(c.id).turns.slice(-3)
  assert(!inspect.chatOnly)
  assert.equal(inspect.mode,'read')
  assert(!readOnly.chatOnly)
  assert.equal(readOnly.mode,'read')
  assert.equal(write.mode,'review')
  assert.equal(write.phoneAccess,'ask')
  assert(!write.chatOnly)
})

// A scheduled task has a durable definition. Each run still needs its own
// live authorization if it can read a project or use a shared cloud model.
function scheduleCase(t,run,scope={}){
  const env=fixture(t,run)
  const {c,store,host,jobs,port}=env,s=host.session
  Object.assign(s,{control:true,trustedPhone:!!scope.phoneGrant,leaseUntil:Date.now()+3600000,ports:new Map([[port.project,port]])})
  jobs.planAllowed=(cfg,chat)=>host.permitsSchedule(cfg,chat)
  const cfg={remoteOwner:digest([s.device]),phonePlan:true,chat:c.id,project:c.project,
    provider:c.provider,model:'qwen3.5:4b',localService:store.prefs.localService,effort:'none',
    mode:'review',timer:randomUUID(),policy:{writes:false,questions:'none'},...scope}
  const chat=store.begin('synthetic timer',[],cfg,{chat:c.id,project:c.project,
    provider:cfg.provider,mode:'review',models:store.prefs.models})
  store.save(chat)
  const turn=chat.turns.at(-1)
  assert.equal(jobs.planAllowed(turn,chat),true)
  return {...env,chat,s,turn,launch:()=>jobs.enqueue(chat,null,{})}
}

for(const event of ['lock-screen','revoke','expire']){
  test('phone plan must still be authorized when its scheduler slot opens · '+event,async t=>{
    const {store,host,calls,jobs,s,launch,chat,done}=scheduleCase(t)
    const parallel=store.prefs.parallel
    store.prefs.parallel=0
    launch()
    assert(jobs.get(chat.id)&&!jobs.get(chat.id).job)
    if(event==='expire')s.leaseUntil=Date.now()-1
    else if(event==='revoke')host.stop()
    else host.pause(event)
    store.prefs.parallel=parallel
    jobs.drain()
    await done()
    assert.equal(calls.length,0)
    assert.equal(store.get(chat.id).turns.at(-1).status,'stopped')
    assert(!jobs.get(chat.id))
  })
}

for(const event of ['lock-screen','revoke']){
  test('phone plan already running receives cancellation · '+event,async t=>{
    const started=Promise.withResolvers(),release=Promise.withResolvers()
    const {host,launch,chat,done,store}=scheduleCase(t,ctx=>{
      started.resolve(ctx)
      return release.promise
    })
    launch()
    const ctx=await started.promise
    if(event==='revoke')host.stop()
    else host.pause(event)
    const cancelled=ctx.controller.signal.aborted
    release.resolve()
    await done()
    assert(cancelled)
    assert.equal(store.get(chat.id).turns.at(-1).status,'stopped')
  })
}

test('expired phone plan cannot send a later request or claim a successful run',async t=>{
  let sent=0,blocked=false
  const {s,jobs,launch,chat,store,done}=scheduleCase(t,async ctx=>{
    await ctx.request('first')
    s.leaseUntil=Date.now()-1
    try{await ctx.request('second')}catch{blocked=true}
  })
  jobs.request=async()=>{sent++}
  launch()
  await done()
  assert.equal(sent,1)
  assert(blocked)
  assert.equal(store.get(chat.id).turns.at(-1).status,'stopped')
})

test('an authorized plan completes, and independent local weather is not a remote job',async t=>{
  for(const remote of [true,false]){
    const {host,launch,chat,done,calls,store}=scheduleCase(t,undefined,{phonePlan:remote})
    launch()
    if(!remote)host.stop()
    await done()
    assert.equal(calls.length,1)
    assert.equal(store.get(chat.id).turns.at(-1).status,'done')
  }
})

test('revoking a second device does not cancel this phone’s scheduled work',async t=>{
  const {host,launch,jobs,chat,done,store,models}=scheduleCase(t)
  const other=new CompanionHost({store,jobs,models})
  other.session={device:'second-phone',confirmed:true}
  launch()
  other.stop()
  await done()
  assert.equal(store.get(chat.id).turns.at(-1).status,'done')
  host.stop()
})

test('revoke between a confirmed phone write and commit, then restart offline without reusing the grant',async t=>{
  const {execute}=await import('../src/actions.mjs')
  let intents=0,denied=0
  const {host,jobs,chat,store,launch,done,turn}=scheduleCase(t,async ctx=>{
    assert(ctx.phoneLive())
    assert(!ctx.memory&&!ctx.chatMemory&&!ctx.persona)
    const c={...ctx,signal:ctx.controller.signal,allowWrite:()=>true,
      announce(){},auto(){},prepareWrite(){intents++;host.stop()}}
    await assert.rejects(execute(c,{name:'Write',input:{file_path:'plan.txt',content:'draft'}}),/aborted|授权|中止|停止/i)
    denied++
  },{phoneGrant:true})
  store.prefs.persona='private-host-profile'
  launch()
  await done()
  assert.equal(intents,1)
  assert.equal(denied,1)
  assert.equal(store.get(chat.id).turns.at(-1).status,'stopped')
  assert.deepEqual(fs.readdirSync(chat.project),[])
  let ranAgain=false
  const fresh=new Store(path.dirname(store.file),store.prefs.project)
  const next=new Scheduler(fresh,()=>{},null,async()=>{ranAgain=true;return {}})
  next.planAllowed=jobs.planAllowed
  const replay=fresh.begin('next scheduled run',[],{timer:turn.timer,phonePlan:true,
    chat:chat.id,project:chat.project,remoteOwner:turn.remoteOwner,phoneGrant:true,
    provider:'local',model:turn.model,localService:turn.localService},
    {chat:chat.id,project:chat.project,provider:'local',mode:'review',models:store.prefs.models})
  next.enqueue(replay,null,{})
  await next.get(chat.id)?.job?.done
  assert.equal(fresh.get(chat.id).turns.at(-1).status,'stopped')
  assert(!ranAgain)
  assert.deepEqual(fs.readdirSync(chat.project),[])
})


test('a callback that outlives a finished phone schedule cannot issue another model call',async t=>{
  let late,sent=0
  const {jobs,launch,chat,done,store}=scheduleCase(t,async ctx=>{
    late=ctx
    await ctx.request('only')
  })
  jobs.request=async()=>{sent++}
  launch()
  await done()
  await assert.rejects(async()=>late.request('orphan'),{name:'AbortError'})
  assert(!late.phoneLive())
  assert.equal(sent,1)
  assert.equal(store.get(chat.id).turns.at(-1).status,'done')
})
