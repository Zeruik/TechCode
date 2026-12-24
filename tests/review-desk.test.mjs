import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawnSync} from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {Store} from '../src/store.mjs'
import {makeOffice} from '../src/create-office.mjs'
import {TaskLedger} from '../src/task-ledger.mjs'
import {TaskPort} from '../src/task-port.mjs'
import {CompanionHost} from '../src/companion-host.mjs'
import {ReviewDesk} from '../src/review-desk.mjs'
import {sha,repack} from '../src/office-parts.mjs'
import {sample} from './picture-fixture.mjs'
import {inspectOffice} from '../src/office-intent.mjs'

test('whole-page review keeps the chosen image within the phone byte limit without dropping objects',()=>{
  const model=new ReviewDesk(null),request={key:'257/8',draft:{edit:'move'}}
  const first={key:'257/7',name:'image',thumb:'a'.repeat(83000)}
  const second={key:'257/8',name:'image',thumb:'b'.repeat(86000)}
  const view={items:[{...first},{...second}]}
  model.safePage(view,request)
  assert.deepEqual(view.items,[{key:first.key,name:first.name},second])
  assert.ok(Buffer.byteLength(JSON.stringify(view))<168000)
  view.items[1].thumb='b'.repeat(168001)
  model.safePage(view,request)
  assert.deepEqual(view.items.map(r=>r.key),['257/7','257/8'])
  assert.ok(!view.items.some(r=>r.thumb))
  assert.throws(()=>model.safePage({...view,notes:'字'.repeat(56000)},request),/页面内容过多/)
})

function setup(t,options={}){
  const temp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'tc-reviews-'))
  const root=path.join(temp,'文 本')
  fs.mkdirSync(root)
  const s=new Store(path.join(temp,'settings'),root)
  const ledger=s.ledger=new TaskLedger(path.join(temp,'db'))
  t.after(()=>{ledger.close();fs.rmSync(temp,{recursive:true,force:true})})
  s.select('local','unittest')
  s.project(root)
  const chat=s.begin('review',[])
  chat.turns[0].status='done'
  chat.options={mode:'review'}
  s.save(chat)
  const thread=chat.id,name='例子.docx'
  const source=path.join(root,name)
  const buffer=makeOffice({file_path:name,paragraphs:['第一处特有信息','原稿','原稿']}).bytes
  fs.writeFileSync(source,buffer)
  const desk=new ReviewDesk(s,options)
  let active=true
  const port=new TaskPort({root,store:s,ledger,jobs:new Map(),device:'one',trustedPhone:true,control:true,valid:()=>active})
  port.reviews=desk
  const local=(action,body={},extra={})=>desk.local({root,thread,port,...extra},{action,name,...body})
  const remote=(op,badge,body={})=>port.handle({v:1,project:port.project,thread,id:randomUUID(),op:'intent.'+op,device:port.device,...badge,...body})
  const open=local('open')
  const row=local('begin',{page:1,source:open.view.source,identity:open.identity,prior:open.prior,priorRevision:open.priorRevision,pinned:'p/2'})
  const draft={edit:'replace',key:'p/2',text:'已修改'}
  const pick=()=>local('preview',{...row,draft})
  const share=(r=row)=>{local('share',r);return desk.badge(port,thread)}
  return {desk,port,local,remote,share,root,name,s,source,thread,row,draft,pick,disable:()=>{active=false}}
}
test('the approved object is the only disclosure and the only modified text; two decisions yield one output',t=>{
  const {desk,port,local,remote,share,thread,draft,root,source,s}=setup(t)
  const before=sha(fs.readFileSync(source))
  const start=share()
  assert.deepEqual(remote('view',start).view.items.map(r=>r.key),['p/2'])
  assert.ok(!JSON.stringify(remote('view',start)).includes('第一处特有信息'))
  assert.throws(()=>remote('preview',start,{draft:{...draft,key:'p/3'}}))
  assert.throws(()=>remote('preview',start,{draft,access:randomUUID()}))
  assert.equal(remote('preview',start,{draft}).accepted,true)
  const badge=desk.badge(port,thread),d=remote('view',badge)
  assert.equal(d.diff.before,'原稿')
  assert.equal(d.diff.after,'已修改')
  assert.equal(fs.readdirSync(root).filter(n=>n.endsWith('.docx')).length,1)
  const req={id:randomUUID()}
  assert.equal(remote('accept',badge,req).accepted,true)
  assert.equal(port.ledger.status(port.device,req.id,port.project,thread).accepted,true)
  assert.throws(()=>remote('accept',badge,req))
  assert.throws(()=>local('accept',badge))
  const saved=local('status',badge)
  assert.equal(saved.state,'verified')
  const copy=fs.readFileSync(path.join(root,saved.relative))
  assert.equal(saved.receipt.sha256,sha(copy))
  assert.deepEqual(inspectOffice(copy,'docx').view.items.map(r=>r.text),['第一处特有信息','已修改','原稿'])
  assert.equal(sha(fs.readFileSync(source)),before)
  assert.equal(fs.readdirSync(root).filter(n=>n.endsWith('.docx')).length,2)
  assert.doesNotThrow(()=>s.bin.restore(s.bin.move(thread,[],null)))
})
test('host revocation, replacement session, a read-only role, expiry and old approval cannot move on to a write',t=>{
  let now=1200
  const {desk,port,local,remote,share,pick,thread,root}=setup(t,{now:()=>now})
  const old=pick()
  const a=share(old)
  assert.equal(desk.badge({...port},thread),undefined)
  port.trustedPhone=false
  assert.throws(()=>remote('accept',a))
  port.trustedPhone=true
  assert.throws(()=>remote('accept',a))
  const b=share(local('status',a))
  now+=600001
  assert.throws(()=>remote('accept',b))
  const c=share(local('status',a))
  local('revoke',c)
  assert.throws(()=>remote('accept',c))
  assert.throws(()=>local('accept',old))
  assert.equal(fs.readdirSync(root).filter(n=>n.endsWith('.docx')).length,1)
})
test('ending a grant discloses a brief reason only to its live port, never the old file or access capability',t=>{
  let now=100
  const {desk,port,remote,thread,local,pick,share,source,name}=setup(t,{now:()=>now})
  const a=share(pick())
  local('revoke',a)
  assert.deepEqual(desk.ended(port,thread),{task:a.task,why:'revoked'})
  assert.equal(desk.ended({...port},thread),undefined)
  assert.equal(desk.ended(port,randomUUID()),undefined)
  port.trustedPhone=false
  assert.equal(desk.ended(port,thread),undefined)
  port.trustedPhone=true
  now+=45000
  assert.equal(desk.ended(port,thread),undefined)
  const b=share(local('status',a))
  assert.equal(desk.ended(port,thread),undefined)
  fs.writeFileSync(source,makeOffice({file_path:name,paragraphs:['新底稿','新内容']}).bytes)
  assert.throws(()=>remote('accept',b))
  assert.equal(desk.badge(port,thread),undefined)
  assert.deepEqual(desk.ended(port,thread),{task:b.task,why:'source'})
  desk.stopPort(port)
  assert.equal(desk.ended(port,thread),undefined)
})
test('an editor lock blocks only that decision before writing, requiring a fresh check',t=>{
  const {root,remote,name,share,pick,desk,port,thread}=setup(t)
  const badge=share(pick()),id=randomUUID()
  const lock=path.join(root,'~$'+name)
  fs.writeFileSync(lock,'private')
  assert.deepEqual(remote('accept',badge,{id}),{accepted:false,reviewBlocked:'editor'})
  assert.equal(desk.badge(port,thread).access,badge.access)
  assert.equal(fs.readdirSync(root).length,2)
  fs.unlinkSync(lock)
  assert.throws(()=>remote('accept',badge,{id}))
  assert.equal(remote('view',badge).state,'preview')
  assert.equal(remote('accept',badge).accepted,true)
  assert.equal(fs.readdirSync(root).length,2)
})
test('changed original, occupied output, undo and stale versions never overwrite a file',t=>{
  const {local,pick,root,draft,source}=setup(t)
  const old=pick()
  const second=local('preview',{...old,draft:{...draft,text:'第二个修改'}})
  const again=local('undo',second)
  assert.equal(again.version,old.version)
  assert.throws(()=>local('accept',old))
  const copy=path.join(root,again.relative)
  fs.writeFileSync(copy,'existing')
  assert.throws(()=>local('accept',again))
  assert.equal(fs.readFileSync(copy,'utf8'),'existing')
  fs.unlinkSync(copy)
  fs.appendFileSync(source,'new data')
  assert.throws(()=>local('accept',again))
  assert.equal(fs.existsSync(copy),false)
  assert.equal(local('cancel',again).state,'cancelled')
})
test('a crash after the write can be reconciled after restart without a second write',t=>{
  let count=0
  const {s,pick,local,root,thread,name}=setup(t,{write:(f,bytes)=>{
    count++;fs.writeFileSync(f,bytes,{flag:'wx'});throw Error('lost acknowledgement')
  }})
  const prev=pick(),unknown=local('accept',prev)
  assert.equal(unknown.state,'unknown')
  const restarted=new ReviewDesk(s,{write:()=>{count++}})
  assert.throws(()=>restarted.local({root,thread},{name,action:'accept',...prev}))
  const verified=restarted.local({root,thread},{name,action:'check',...unknown})
  assert.equal(verified.state,'verified')
  assert.equal(count,1)
})
test('terminate after a durable copy but before its receipt: cold start verifies once and never replays',t=>{
  const {s,root,source,thread,name,pick}=setup(t)
  const prev=pick(),before=sha(fs.readFileSync(source))
  const child=spawnSync(process.execPath,['--input-type=module','-e',[
    "import fs from 'node:fs'",
    'import {ReviewDesk} from '+JSON.stringify(new URL('../src/review-desk.mjs',import.meta.url).href),
    'const {root,thread,dir,name,prev}=JSON.parse(fs.readFileSync(0))',
    'const s={history:new Map([[thread,{project:root}]]),dir:()=>dir}',
    "const d=new ReviewDesk(s,{write:(f,b)=>{fs.writeFileSync(f,b);fs.fsyncSync(f);process.exit(71)}})",
    "d.local({root,thread},{action:'accept',name,...prev})"
  ].join('\n')],{input:JSON.stringify({root,thread,dir:s.dir(thread),name,prev}),timeout:12000,windowsHide:true})
  assert.equal(child.status,71,child.stderr?.toString())
  const reboot=()=>new ReviewDesk(new Store(path.join(path.dirname(root),'settings'),root),{write:()=>assert.fail('replay')})
  const fresh=reboot(),pending=fresh.local({root,thread},{name,action:'open'}).review
  assert.equal(pending.state,'writing')
  assert.equal(pending.until,0)
  assert.throws(()=>fresh.local({root,thread},{name,...prev,action:'accept'}))
  const record=fresh.local({root,thread},{name,...pending,action:'check'})
  assert.equal(record.state,'verified')
  assert.equal(record.receipt.sha256,sha(fs.readFileSync(path.join(root,prev.relative))))
  assert.equal(reboot().local({root,thread},{action:'open',name}).review.receipt.sha256,record.receipt.sha256)
  assert.equal(sha(fs.readFileSync(source)),before)
  assert.equal(fs.readdirSync(root).filter(n=>n.endsWith('.docx')).length,2)
})
test('out of space during publish keeps the partial file unverified; a later check never overwrites it',t=>{
  const {local,root,pick}=setup(t,{write:(f,bytes)=>{
    fs.writeFileSync(f,bytes.subarray(0,200),{flag:'wx'})
    throw Object.assign(Error(),{code:'ENOSPC'})
  }})
  const p=pick(),late=local('accept',p)
  assert.equal(late.state,'unknown')
  assert.equal(local('check',late).state,'unknown')
  assert.equal(fs.statSync(path.join(root,p.relative)).size,200)
  assert.throws(()=>local('accept',p))
})

for(const cause of ['revoked','expired','replaced','another writer']){
  test('the final publication fence notices '+cause+' after persisting approval',t=>{
    let now=137,active=false,other=false,hits=0
    const fixture=setup(t,{now:()=>now,busy:()=>other,signal:()=>{
      if(!active)return
      const {desk,port,root,thread,source,name}=fixture
      const row=desk.load(desk.context(root,thread))
      if(row?.state!=='writing')return
      hits++
      if(cause==='revoked')desk.stopPort(port)
      if(cause==='expired')now+=600001
      if(cause==='another writer')other=true
      if(cause==='replaced')fs.writeFileSync(source,makeOffice({file_path:name,paragraphs:['手动改过','原稿','原稿']}).bytes)
    }})
    const {s,port,local,remote,share,pick,root,thread,source}=fixture
    const before=sha(fs.readFileSync(source))
    const badge=share(pick()),id=randomUUID()
    active=true
    remote('accept',badge,{id})
    active=false
    assert.equal(hits,1)
    assert.deepEqual(fs.readdirSync(root).filter(x=>x.endsWith('.docx')),[fixture.name])
    assert.equal(sha(fs.readFileSync(source))===before,cause!=='replaced')
    assert.equal(local('status',badge).state,'unknown')
    assert.throws(()=>remote('accept',badge,{id}))
    const fresh=new ReviewDesk(s)
    assert.equal(fresh.badge(port,thread),undefined)
    assert.throws(()=>fresh.remote(port,{...badge,id,thread,op:'intent.accept'}))
    const state=fresh.local({root,thread},{action:'open',name:fixture.name}).review
    assert.equal(state.state,'unknown')
    assert.equal(state.receipt,null)
    assert.deepEqual(fs.readdirSync(root).filter(x=>x.endsWith('.docx')),[fixture.name])
  })
}

for(const event of ['lock-screen','suspend'])test('a pending copy decision cannot outlive '+event+', even after the pairing resumes',t=>{
  const {desk,port,local,remote,share,pick,thread,root,s}=setup(t)
  const host=new CompanionHost({store:s,reviews:desk,jobs:{entries:new Map()}})
  const session=host.session={confirmed:true,leaseUntil:Date.now()+300000,all:true,entries:[],device:port.device,ports:new Map([[port.project,port]])}
  host.watch=()=>{}
  port.valid=()=>host.active(session)
  const active=share(pick())
  const history=()=>port.handle({v:1,device:port.device,project:port.project,op:'thread.history',thread})
  const revision=history().revision
  host.pause(event)
  assert.throws(()=>remote('accept',active))
  host.resume(event==='suspend'?'resume':'unlock-screen')
  assert(host.active(session))
  assert.throws(()=>remote('accept',active))
  assert.equal(fs.readdirSync(root).filter(n=>n.endsWith('.docx')).length,1)
  assert.notEqual(history().revision,revision)
  const restored=local('status',active)
  assert.equal(restored.state,'preview')
  const fresh=share(restored)
  assert.notEqual(fresh.access,active.access)
  assert(remote('accept',fresh).accepted)
  assert.equal(local('status',fresh).state,'verified')
})
test('a thread authority cycle stales even a prepared start whose model and last turn have not changed',t=>{
  const {port,thread,s}=setup(t)
  const base={v:1,device:port.device,project:port.project,thread}
  const state=()=>port.handle({...base,op:'thread.history'})
  const before=state()
  let writes=0
  port.start=()=>{writes++}
  const operation={...base,op:'turn.start',turn:before.turn,revision:before.revision,text:'prepared earlier',id:randomUUID()}
  port.retire(randomUUID())
  assert.equal(before.revision,state().revision)
  port.retire(thread,s.get(thread))
  const after=state()
  assert.notEqual(before.revision,after.revision)
  assert.throws(()=>port.handle(operation))
  assert.equal(writes,0)
  assert(port.handle({...operation,id:randomUUID(),revision:after.revision}).accepted)
  assert.equal(writes,1)
})
test('WPS review is local to the approved receipt, does not follow a same-name replacement or expand a phone grant',t=>{
  const {desk,root,local,remote,share,thread}=setup(t)
  const read=body=>desk.local({root,thread:null},{name:'三个页.pptx',...body})
  const file=path.join(root,'三个页.pptx')
  fs.writeFileSync(file,makeOffice({file_path:'a.pptx',slides:[
    {title:'Start',bullets:['A']},{title:'Old',bullets:['B']},{title:'End',bullets:['C']}
  ]}).bytes)
  const open=read({action:'open',page:2})
  const pick=read({action:'begin',page:2,source:open.view.source,identity:open.identity,
    prior:open.prior,priorRevision:open.priorRevision,pinned:'257/2'})
  const preview=read({...pick,action:'preview',draft:{key:'257/2',edit:'replace',text:'New'}})
  assert.throws(()=>desk.presentation(root,null,{...preview,name:'三个页.pptx'}))
  const done=read({...preview,action:'accept'})
  const args={name:'三个页.pptx',task:done.task,revision:done.revision,sha256:done.receipt.sha256}
  const proof=desk.presentation(root,null,args)
  assert.equal(proof.target.textDigest,sha('New'))
  assert.equal(proof.same(),true)
  assert.throws(()=>desk.presentation(root,thread,args))
  assert.throws(()=>desk.presentation(root,null,{...args,revision:1}))
  assert.throws(()=>desk.presentation(root,null,{...args,name:'other.pptx'}))
  assert.throws(()=>remote('readPresentation',share(),{...args,confirmed:true}))
  const copy=path.join(root,done.relative)
  fs.renameSync(copy,copy+'.previous')
  fs.copyFileSync(copy+'.previous',copy)
  assert.equal(proof.same(),false)
  assert.throws(()=>desk.presentation(root,null,args))
  assert.equal(read({action:'slide',name:done.relative}).changed,true)
  fs.writeFileSync(copy,'changed')
  assert.throws(()=>desk.presentation(root,null,args))
})

test('a shared review appears in the work inbox without copying its contents or its grant',t=>{
  const {desk,port,share,thread,draft,remote,local}=setup(t)
  const list=()=>port.handle({v:1,device:port.device,project:port.project,op:'thread.list',filter:'waiting'})
  assert.equal(list().counts.waiting,0)
  const card=share()
  const after=list()
  assert.equal(after.counts.waiting,1)
  assert.equal(after.rows[0].review,'pick')
  for(const privateValue of [card.title,card.access,card.source,card.task,'第一处特有信息']){
    assert.ok(!JSON.stringify(after).includes(privateValue))
  }
  assert.equal(after.rows[0].waiting,false)
  remote('preview',card,{draft})
  assert.equal(list().rows[0].review,'preview')
  local('revoke',desk.badge(port,thread))
  assert.equal(list().counts.waiting,0)
})
test('compare A and B inside one grant, never expose earlier private drafts or reuse approval',t=>{
  const {port,desk,share,thread,pick,draft,local,remote,root}=setup(t)
  const privatePreview=pick()
  const start=share(local('preview',{...privatePreview,draft:{...draft,text:'方案甲'}}))
  const badge=()=>desk.badge(port,thread)
  const latest=()=>remote('view',badge())
  assert.equal(latest().alternative,undefined)
  assert.deepEqual(latest().trail.map(v=>v.op),['share'])
  assert.throws(()=>remote('preview',start,{restoreVersion:privatePreview.version}))
  remote('preview',start,{draft:{...draft,text:'方案乙'}})
  const b=badge(),second=latest()
  assert.deepEqual(second.alternative,{version:start.version,key:draft.key,edit:draft.edit,field:second.diff.field,after:'方案甲'})
  assert.throws(()=>remote('preview',b,{restoreVersion:start.version,draft:{...draft,text:'别的'}}))
  assert.equal(remote('preview',b,{restoreVersion:start.version}).accepted,true)
  const first=latest()
  assert.equal(first.diff.after,'方案甲')
  assert.equal(first.alternative.after,'方案乙')
  assert.throws(()=>remote('accept',start))
  assert.throws(()=>remote('accept',b))
  assert.equal(fs.readdirSync(root).length,1)
  const again=share(badge())
  assert.notEqual(again.access,start.access)
  assert.equal(latest().alternative,undefined)
  assert.throws(()=>remote('preview',again,{restoreVersion:b.version}))
  remote('accept',again)
  assert.equal(latest().state,'verified')
  assert.equal(latest().alternative,undefined)
  assert.equal(fs.readdirSync(root).length,2)
})
test('a model or permission identity change ends remote review but preserves the local preview',t=>{
  const {s,desk,port,share,thread,pick,remote,local,root}=setup(t)
  const badge=share(pick())
  const c=s.get(thread)
  c.options.model='another-model'
  s.save(c)
  assert.throws(()=>remote('accept',badge))
  assert.equal(desk.badge(port,thread),undefined)
  assert.equal(desk.ended(port,thread).why,'authority')
  const draft=local('status',badge)
  assert.equal(draft.state,'preview')
  assert.equal(draft.diff.after,'已修改')
  assert.equal(fs.readdirSync(root).length,1)
  const newGrant=share(draft)
  port.retire(thread,c)
  assert.throws(()=>remote('accept',newGrant))
  assert.equal(fs.readdirSync(root).length,1)
})

for(const cycle of [false,true])test('phone model handoff invalidates the approval even when foreground choices stay unchanged'+(cycle?' and the phone switches back':''),t=>{
  const {s,desk,port,local,remote,share,thread,root,pick}=setup(t)
  const initial=s.get(thread),first=initial.turns.at(-1)
  initial.options.model=first.model
  s.save(initial)
  const g=share(pick())
  const submit=model=>{
    const c=s.begin('只查看预览',[],{companion:port.device,localService:first.localService},
      {...s.prefs,chat:thread,models:{...s.prefs.models,local:model}})
    assert.equal(c.options.model,first.model)
    assert.equal(c.turns.at(-1).model,model)
    c.turns.at(-1).status='done'
    s.save(c)
  }
  submit('qa-reader:1b')
  if(cycle)submit(first.model)
  assert.throws(()=>remote('accept',g))
  assert.equal(fs.readdirSync(root).length,1)
  assert.equal(desk.badge(port,thread),undefined)
  assert.equal(desk.ended(port,thread)?.why,'authority')
  const same=local('status',g)
  assert.equal(same.state,'preview')
  assert.equal(same.diff.after,'已修改')
  const fresh=share(same)
  assert.notEqual(fresh.access,g.access)
  assert.throws(()=>remote('accept',g))
  submit(cycle?first.model:'qa-reader:1b')
  assert.equal(desk.badge(port,thread)?.access,fresh.access)
  remote('accept',fresh)
  assert.equal(fs.readdirSync(root).length,2)
})

for(const change of [{kind:'compatible'},{chatOnly:true}])test('rechecking the same URL cannot revive a review after local access changes '+Object.keys(change)[0],t=>{
  const {s,desk,port,remote,share,thread,root,pick}=setup(t)
  const chat=s.get(thread)
  const local={url:'http://127.0.0.1:19298',kind:'ollama',model:'unittest'}
  if(change.chatOnly)local.kind='compatible'
  const update=options=>{
    chat.options.localService={...local,...options}
    s.save(chat)
  }
  update({})
  const badge=share(pick())
  update(change)
  update({})
  assert.throws(()=>remote('accept',badge))
  assert.equal(fs.readdirSync(root).length,1)
  assert.equal(desk.ended(port,thread)?.why,'authority')
})

test('numeric inputs remain local to desktop, including with an active full-sheet review',t=>{
  const {local,remote,root,row,share,thread,desk,port}=setup(t)
  local('cancel',row)
  const name='输入.xlsx'
  const source=path.join(root,name)
  const raw=Buffer.from(makeOffice({file_path:name,rows:[['A-01',7]]}).bytes)
  fs.writeFileSync(source,raw)
  const open=local('open',{name})
  const cursor=local('begin',{name,page:1,source:open.view.source,identity:open.identity,prior:open.prior,priorRevision:open.priorRevision})
  const grant=share({...cursor,name})
  const remoteView=remote('view',grant).view
  assert.equal(remoteView.items[1].edit,undefined)
  const draft={edit:'number',key:'cell/B1',text:'19'}
  assert.throws(()=>remote('preview',grant,{draft}))
  const shared=local('status',{...cursor,name})
  assert.throws(()=>local('preview',{...shared,name,draft}))
  const ended=local('revoke',{...shared,name})
  assert.equal(desk.badge(port,thread),undefined)
  const ready=local('preview',{...ended,name,draft})
  assert.equal(ready.shareable,false)
  assert.throws(()=>share({...ready,name}))
  const outcome=local('accept',{...ready,name})
  assert.equal(outcome.state,'verified')
  assert.deepEqual(fs.readFileSync(source),raw)
})

for(const pending of [true,false])test('identical replacement is not the approved copy while '+(pending?'pending':'verified'),t=>{
  const {local,root,pick}=setup(t,pending?{write:(f,b)=>{fs.writeFileSync(f,b);throw Error('lost receipt')}}:{})
  const p=pick(),result=local('accept',p),file=path.join(root,p.relative)
  assert.equal(result.state,pending?'unknown':'verified')
  fs.renameSync(file,file+'.old')
  fs.copyFileSync(file+'.old',file)
  if(pending)assert.equal(local('check',result).state,'unknown')
  else assert.equal(local('status',result).changed,true)
  assert.deepEqual(fs.readFileSync(file),fs.readFileSync(file+'.old'))
})

test('no file identity in an interrupted legacy record: matching bytes cannot create a receipt',t=>{
  const {s,root,thread,name,pick,local}=setup(t,{write(fd,b){fs.writeFileSync(fd,b);throw Error('lost')}})
  const p=pick(),pending=local('accept',p)
  const file=path.join(s.dir(thread),'review-lock.json')
  const record=JSON.parse(fs.readFileSync(file))
  delete record.outputIdentity
  fs.writeFileSync(file,JSON.stringify(record))
  const fresh=new ReviewDesk(s)
  const checked=fresh.local({root,thread},{action:'check',name,...pending})
  assert.equal(checked.state,'unknown')
  assert.equal(checked.receipt,null)
})

test('missing copy after receipt stays missing through restart and cannot be replayed',t=>{
  const {s,root,thread,name,pick,local}=setup(t)
  const p=pick(),done=local('accept',p)
  const saved=path.join(root,p.relative)
  fs.unlinkSync(saved)
  const fresh=new ReviewDesk(s)
  const opened=fresh.local({root,thread},{action:'open',name}).review
  assert.equal(opened.changed,true)
  assert.equal(opened.receipt.sha256,done.receipt.sha256)
  assert.throws(()=>fresh.local({root,thread},{action:'accept',name,...p}))
  assert.equal(fs.existsSync(saved),false)
})


test('taking over a picture withdraws the phone decision and renewing never restores access',t=>{
  const {desk,port,local,remote,thread,root,row}=setup(t)
  local('cancel',row)
  const name='Coast.pptx'
  fs.writeFileSync(path.join(root,name),repack(sample()))
  const call=(action,options={})=>local(action,{name,...options})
  const o=call('open',{page:2})
  const pick=call('begin',{source:o.view.source,page:2,identity:o.identity,pinned:'257/7',prior:o.prior,priorRevision:o.priorRevision})
  const draft={edit:'move',key:'257/7',instruction:'右移5毫米'}
  const preview=call('preview',{...pick,draft})
  const shared=call('share',preview)
  const badge=desk.badge(port,thread)
  const visible=remote('view',badge)
  assert.deepEqual(visible.view.items.map(o=>o.key),['257/7'])
  assert.doesNotMatch(JSON.stringify(visible),/pictureBase|canHold|Board/)
  assert.throws(()=>remote('hold',badge))
  assert.throws(()=>call('hold',preview))
  const frozen=call('hold',shared)
  assert.equal(frozen.review.state,'held')
  assert.equal(desk.badge(port,thread),undefined)
  assert.equal(desk.ended(port,thread).why,'revoked')
  for(const op of ['view','preview','accept','cancel'])assert.throws(()=>remote(op,badge))
  assert.throws(()=>call('share',frozen.review))
  const fresh=call('renew',{task:shared.task,revision:frozen.review.revision,identity:frozen.identity,source:frozen.view.source})
  assert.equal(fresh.until,0)
  assert.equal(desk.badge(port,thread),undefined)
  const reshare=call('share',fresh)
  const next=desk.badge(port,thread)
  assert.notEqual(next.access,badge.access)
  assert.throws(()=>remote('accept',{...next,access:badge.access}))
  assert.throws(()=>remote('accept',badge))
  assert.equal(fs.existsSync(path.join(root,reshare.relative)),false)
  assert.equal(remote('accept',next).accepted,true)
  assert.equal(call('open').review.state,'verified')
})
