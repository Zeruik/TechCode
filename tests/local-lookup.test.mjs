import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {LocalLookup} from '../src/local-lookup.mjs'
import {Store} from '../src/store.mjs'

function sample(t){
  const mount=fs.mkdtempSync(path.join(os.tmpdir(),'tc-search-'))
  t.after(()=>fs.rmSync(mount,{recursive:true,force:true}))
  const [a,b,c]=['A','B','C'].map(n=>{
    const root=path.join(mount,n,'同名')
    fs.mkdirSync(root,{recursive:true})
    fs.writeFileSync(path.join(root,'说明.md'),'# 规范\n蓝鲸 '+n+' 港区\n')
    return root
  })
  const h='9'.repeat(64)
  const store={
    prefs:{project:a,projects:[a,c],folders:{[a]:[b]},chat:'c1',memories:{[a]:'蓝鲸 总约定',[c]:'蓝鲸 C'}},
    change(data){this.prefs={...this.prefs,...data}},
    history:new Map(['c1','c2','c3','c4'].map((id,i)=>[id,{id,title:id,project:i===2?c:a,archived:i===3}])),
    notes:new Map([['c2',[{turn:'t2',at:1,shared:'蓝鲸 B条目',root:a,local:'蓝鲸 绝密'}]],['c3',[{turn:'t3',shared:'蓝鲸 C条目',root:c}]],['c4',[{turn:'t4',shared:'蓝鲸 已归档',root:a}]]]),
    get(){return {id:'c1',project:a,turns:[{id:'first',media:[{id:'m1',pdfHash:h,name:'PDF.pdf',pdfScope:'2',previewHash:'ok'}]}]}},
    mediaPreview(){return {pdfHash:h,pdfScope:'2',name:'PDF.pdf',text:'[PDF 1 / 3]\n蓝鲸 P1\n[PDF 2 / 3]\n蓝鲸 P2\n[PDF 3 / 3]\n蓝鲸 P3'}}
  }
  const lookup=new LocalLookup(store),start=()=>lookup.open({chat:'c1',project:a})
  const view=start()
  const args={id:view.id,query:'蓝鲸',roots:view.roots.map(r=>r.id),memory:true,pdf:true}
  return {lookup,store,a,b,c,view,args,start}
}
test('earlier PDF refs expire as the attachment moves out of the latest eight',async t=>{
  const {lookup,store,args}=sample(t)
  const hit=(await lookup.search({...args,memory:false,roots:[]})).rows[0]
  assert.equal(hit.kind,'pdf')
  const chat=store.get()
  store.get=()=>chat
  for(let i=0;i<8;i++){
    chat.turns.push({id:'next'+i,media:[{...chat.turns[0].media[0],id:'pdf'+i}]})
  }
  const read=store.mediaPreview,seen=[]
  store.mediaPreview=(chat,turn,id)=>{seen.push(id);return read(chat,turn,id)}
  await assert.rejects(lookup.check({id:args.id,hit:hit.id}),/检索范围已变化/)
  assert.deepEqual(seen,[],'out-of-range previews must not even be reopened')
  chat.turns.pop()
  await assert.rejects(lookup.check({id:args.id,hit:hit.id}),'an expired ref stays dead even after removing the newest attachment')
  chat.turns.push({id:'next7',media:[{...chat.turns[0].media[0],id:'pdf7'}]})
  const fresh=await lookup.search({...args,memory:false,roots:[]})
  assert.equal(fresh.rows.length,8)
  assert.ok(fresh.rows.every(r=>r.source!==hit.source))
  assert.ok(!seen.includes('m1'))
})
test('restoring the same manual note or switching away and back cannot revive a real open picker',async t=>{
  const {a}=sample(t)
  const db=new Store(path.join(path.dirname(a),'state'),a)
  db.select('local','unittest')
  db.project(a)
  const lookup=new LocalLookup(db)
  const open=()=>lookup.open({chat:db.prefs.chat,project:a})
  const contents={[a]:'测试记忆标记'}
  db.change({memories:contents})
  const first=open()
  const {rows}=await lookup.search({id:first.id,query:'测试记忆',memory:true})
  assert.equal(rows.length,1)
  db.change({memories:{}})
  db.change({memories:contents})
  await assert.rejects(lookup.check({id:first.id,hit:rows[0].id}))
  const second=open()
  db.change({autoNotes:false})
  db.change({autoNotes:true})
  await assert.rejects(lookup.search({id:second.id,query:'测试',memory:true}))
  const next=open()
  db.change({theme:'dark'})
  assert.equal((await lookup.search({id:next.id,query:'测试记忆',memory:true})).rows.length,1)
})
test('clearing a project note invalidates the previous lookup rather than letting a restore re-enable its hit',async t=>{
  const {lookup,store,args,a}=sample(t)
  const before=store.prefs.memories[a]
  const row=(await lookup.search(args)).rows.find(r=>r.excerpt.includes('总约定'))
  store.change({memories:{[a]:''}})
  await assert.rejects(lookup.check({id:args.id,hit:row.id}))
  store.change({memories:{[a]:before}})
  await assert.rejects(lookup.check({id:args.id,hit:row.id}))
})
test('desktop only. identical names, allowed notes and page two have separate, traceable results',async t=>{
  const {view,lookup,store,args,start}=sample(t)
  assert.equal(view.roots.length,2)
  const results=await lookup.search(args)
  const files=results.rows.filter(r=>r.kind==='file')
  assert.equal(files.length,2)
  assert.equal(new Set(files.map(r=>r.root)).size,2)
  assert.equal(new Set(files.map(r=>r.source)).size,2)
  assert.equal(files[0].line,2)
  const text=JSON.stringify(results)
  assert.doesNotMatch(text,/C条目|已归档|绝密|P1|P3/)
  for(const word of ['总约定','B条目','P2'])assert.ok(results.rows.some(r=>r.excerpt.includes(word)))
  assert.equal(results.rows.find(r=>r.kind==='pdf').page,2)
  assert.ok(!JSON.stringify(store.prefs).includes('港区'))
  const next=start()
  assert.equal(next.projectId,view.projectId)
  assert.equal(next.roots[0].id,view.roots[0].id)
  assert.notEqual(next.id,view.id)
  await assert.rejects(lookup.search(args))
})
test('no path from the renderer, stale selection, cross-project tab and cancelled queries cannot authorize reads',async t=>{
  const {lookup,args,store,c,b}=sample(t)
  await assert.rejects(lookup.search({...args,roots:[c]}))
  const out=await lookup.search({...args,roots:[args.roots[1]],memory:false,pdf:false})
  assert.equal(out.rows.length,1)
  assert.ok(out.rows[0].excerpt.includes('B 港区'))
  const pending=lookup.search(args)
  store.change({folders:{}})
  await assert.rejects(pending)
  await assert.rejects(lookup.search(args))
  store.change({folders:{[store.prefs.project]:[b]}})
  await assert.rejects(lookup.search(args))
  assert.throws(()=>lookup.open({project:c,chat:'c1'}))
  const session=lookup.open({project:store.prefs.project,chat:'c1'})
  const cancel=lookup.search({...args,id:session.id,roots:[session.roots[0].id]})
  lookup.close(session.id)
  await assert.rejects(cancel)
})
test('file version and root identity survive relaunch but reject replacement and linked or private data',async t=>{
  const {lookup,args,a,b,start,store,view}=sample(t)
  const file=path.join(a,'说明.md')
  fs.linkSync(path.join(b,'说明.md'),path.join(a,'别名.md'))
  fs.mkdirSync(path.join(a,'.git'))
  fs.writeFileSync(path.join(a,'.git','说明.md'),'蓝鲸 不公开')
  fs.writeFileSync(path.join(a,'invalid.md'),Buffer.from([255,252,...Buffer.from('蓝鲸')]))
  fs.writeFileSync(path.join(a,'密码.txt'),'蓝鲸 api_key=TEST')
  fs.symlinkSync(b,path.join(a,'跳转'),'junction')
  const part={...args,roots:[args.roots[0]],memory:false,pdf:false}
  const {rows:[first,...other]}=await lookup.search(part)
  assert.equal(other.length,0)
  assert.match((await lookup.check({id:args.id,hit:first.id})).excerpt,/A 港区/)
  fs.writeFileSync(file,'新版 蓝鲸 2026')
  await assert.rejects(lookup.check({id:args.id,hit:first.id}))
  const {rows:[second]}=await lookup.search(part)
  assert.equal(first.source,second.source)
  assert.notEqual(first.version,second.version)
  assert.equal(new LocalLookup(store).open({project:a,chat:'c1'}).projectId,view.projectId)
  fs.renameSync(a,a+'-old')
  fs.mkdirSync(a)
  fs.writeFileSync(file,'蓝鲸 另一个同名目录')
  await assert.rejects(lookup.search(part))
  const fresh=start()
  assert.notEqual(fresh.projectId,view.projectId)
  assert.notEqual(fresh.roots[0].id,view.roots[0].id)
})
test('forgetting or opting out invalidates issued snippets and later lookups',async t=>{
  const {lookup,args,store,start}=sample(t)
  const {rows}=await lookup.search(args)
  const notes=rows.find(r=>r.excerpt.includes('B条目'))
  store.change({autoNotes:false})
  await assert.rejects(lookup.check({id:args.id,hit:notes.id}))
  const get=store.get
  store.get=()=>{const a=get();a.turns[0].omitMemory=true;return a}
  const {rows:now}=await lookup.search({...args,id:start().id,roots:[]})
  assert.ok(now.find(r=>r.excerpt.includes('总约定')))
  assert.ok(!now.find(r=>r.excerpt.includes('B条目')||r.kind==='pdf'))
})
test('a nested project, a lost PDF binding or an older search does not preserve a read handle',async t=>{
  const {lookup,store,args,a,start}=sample(t)
  const folder=path.join(a,'inner')
  fs.mkdirSync(folder)
  fs.writeFileSync(path.join(folder,'说明.md'),'蓝鲸 禁止引用')
  store.change({projects:[...store.prefs.projects,folder]})
  await assert.rejects(lookup.search(args))
  const current={...args,id:start().id}
  const first=lookup.search(current)
  const live=lookup.search(current)
  await assert.rejects(first)
  const {rows}=await live
  assert.ok(!rows.some(r=>r.excerpt.includes('禁止引用')))
  const page=rows.find(r=>r.kind==='pdf')
  const read=store.mediaPreview
  store.mediaPreview=()=>({...read(),pdfScope:'all'})
  await assert.rejects(lookup.check({id:current.id,hit:page.id}))
  const next=await lookup.search(current)
  assert.ok(next.partial&&!next.rows.some(r=>r.kind==='pdf'))
  await assert.rejects(lookup.check({id:current.id,hit:rows[0].id}))
})
test('links and query syntax never become templates, regex or paths',async t=>{
  const {lookup,args}=sample(t)
  const {rows}=await lookup.search({...args,query:'../*'})
  assert.equal(rows.length,0)
  for(const q of ['',null,'  ','*'.repeat(101)])await assert.rejects(lookup.search({...args,query:q}))
  const result=await lookup.search({...args,query:'说明.MD'})
  assert.equal(result.rows.length,2)
  assert.ok(result.rows.every(r=>r.byName))
})

test('source lines and excerpts point to original text after compatibility expansion and composition',async t=>{
  const {a,lookup,args}=sample(t)
  const cases=[['ﬃ'.repeat(90),'蓝靛羽毛'],['A\u030a'.repeat(105),'画眉鸟'],['İ'.repeat(120),'㍿'],['A𐐁B','橘猫']]
  for(const [prefix,needle] of cases){
    const context=prefix+'\n短行\n\n'+needle+'\n不应落到这一行\n'
    fs.writeFileSync(path.join(a,'原版.md'),context)
    const results=await lookup.search({...args,query:needle.normalize('NFKC')})
    assert.equal(results.rows.length,1)
    const [row]=results.rows
    assert.equal(row.line,4)
    assert(row.excerpt.includes(needle))
    assert(row.excerpt.isWellFormed())
    assert.deepEqual(await lookup.check({id:args.id,hit:row.id}),row)
  }
})
test('related words require opt-in, are labelled, ranked below literal matches and obey scope',async t=>{
  const {a,b,lookup,args}=sample(t)
  fs.writeFileSync(path.join(a,'check.md'),'退出码为 3')
  fs.writeFileSync(path.join(a,'Exit Code.md'),'unrelated')
  fs.writeFileSync(path.join(b,'Exit Code.md'),'wrong root')
  const input={id:args.id,roots:[args.roots[0]],query:'退出码'}
  const exact=await lookup.search(input)
  assert.equal(exact.rows.length,1)
  assert.equal(exact.rows[0].name,'check.md')
  const both=await lookup.search({...input,related:true})
  assert.deepEqual(both.rows.map(r=>r.name),['check.md','Exit Code.md'])
  assert.equal(both.rows[1].related,'exit code')
  assert(!both.rows[0].related)
  assert.equal((await lookup.check({id:input.id,hit:both.rows[1].id})).related,'exit code')
  assert.deepEqual((await lookup.search({...input,query:'找不到的概念',related:true})).rows,[])
  await assert.rejects(lookup.check({id:input.id,hit:both.rows[1].id}))
})

test('English dictionary terms respect word boundaries, ordinary substring search remains available',async t=>{
  const {a,lookup,args}=sample(t)
  fs.writeFileSync(path.join(a,'archive.txt'),'subcachepool\nNo value')
  fs.writeFileSync(path.join(a,'metadata.md'),'stage1cache\nRead from cache now.')
  const exact=await lookup.search({...args,query:'cache'})
  assert.equal(exact.rows.length,2)
  const result=await lookup.search({...args,query:'缓存',related:true})
  assert.equal(result.rows.length,1)
  assert.equal(result.rows[0].line,2)
  assert.equal(result.rows[0].related,'cache')
})

test('discarded data counts towards the scan cap and cancellation between open and read prevents consumption',async t=>{
  const {a,lookup,args}=sample(t)
  const roots=[args.roots[0]]
  for(let n=0;n<53;n++){
    const file=path.join(a,'skip-'+n+'.txt')
    fs.writeFileSync(file,Buffer.alloc(1))
    fs.truncateSync(file,512*1024)
  }
  let bytes=0,cancel=false
  const open=fs.promises.open.bind(fs.promises)
  t.mock.method(fs.promises,'open',async (...params)=>{
    const handle=await open(...params),read=handle.read.bind(handle)
    if(cancel)lookup.close(args.id)
    handle.read=async(...a)=>{const x=await read(...a);bytes+=x.bytesRead;return x}
    return handle
  })
  const result=await lookup.search({...args,roots,memory:false,pdf:false,query:'NOT PRESENT'})
  assert(result.partial)
  assert(bytes<=24*1024*1024&&bytes>=23*1024*1024)
  bytes=0;cancel=true
  await assert.rejects(lookup.search({...args,roots:[args.roots[1]],memory:false,pdf:false}))
  assert.equal(bytes,0)
})

test('deselecting a source invalidates every issued result and in-flight work without reopening the picker',async t=>{
  const {lookup,args}=sample(t)
  const old=await lookup.search(args)
  const pending=lookup.search(args)
  const stopped=assert.rejects(pending,/检索范围/)
  assert.equal(lookup.invalidate({id:args.id,epoch:1}),true)
  await stopped
  for(const row of old.rows)await assert.rejects(lookup.check({id:args.id,hit:row.id}))
  await assert.rejects(lookup.search(args))
  const now=await lookup.search({...args,epoch:1,roots:[],pdf:false})
  assert(now.rows.length&&now.rows.every(r=>r.kind==='memory'))
  assert.equal(lookup.invalidate({id:args.id,epoch:1}),false)
  const check={id:args.id,hit:now.rows[0].id,epoch:1}
  assert.equal((await lookup.check(check)).kind,'memory')
  assert(lookup.invalidate({id:args.id,epoch:2}))
  await assert.rejects(lookup.check(check))
  assert.equal(lookup.session.query,null)
})
test('a failed version check retires its whole result set; a concurrent new search stays usable',async t=>{
  const {lookup,args,a}=sample(t)
  const {rows}=await lookup.search(args)
  const one=rows.find(r=>r.root===args.roots[0]),other=rows.find(r=>r.kind==='pdf')
  fs.writeFileSync(path.join(a,'说明.md'),'蓝鲸 A2')
  await assert.rejects(lookup.check({id:args.id,hit:one.id}))
  await assert.rejects(lookup.check({id:args.id,hit:other.id}))
  const next=await lookup.search(args)
  const late=assert.rejects(lookup.check({id:args.id,hit:next.rows.find(r=>r.root).id}))
  const current=await lookup.search({...args,memory:false,roots:[]})
  await late
  assert.equal((await lookup.check({id:args.id,hit:current.rows[0].id})).page,2)
})
test('optional multi-term local lookups explain each match and never mix terms from different files',async t=>{
  const {lookup,args,a,b}=sample(t)
  fs.writeFileSync(path.join(a,'sample.md'),'已核对 蓝鲸\n未清理 cache')
  fs.writeFileSync(path.join(b,'exact.md'),'蓝鲸 缓存')
  fs.writeFileSync(path.join(b,'ignored.md'),'蓝鲸 subcachepool')
  const req={...args,query:'蓝鲸 缓存'}
  assert.deepEqual((await lookup.search(req)).rows.map(x=>x.name),['exact.md'])
  const {rows}=await lookup.search({...req,related:true})
  assert.deepEqual(rows.map(x=>x.name),['exact.md','sample.md'])
  assert.deepEqual(rows[1].matches,['蓝鲸','cache'])
  const source=await lookup.check({id:args.id,hit:rows[1].id})
  assert.deepEqual(source.matches,rows[1].matches)
  assert.equal((await lookup.search({...req,related:true,roots:[args.roots[1]]})).rows.length,1)
  assert.deepEqual((await lookup.search({...req,related:true,query:'一号不存在 缓存'})).rows,[])
})
