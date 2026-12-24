import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import test from 'node:test'
import assert from 'node:assert/strict'
import {linkedBook} from './cell-links-book.mjs'
import {makeOffice} from '../src/create-office.mjs'
import {ReviewDesk} from '../src/review-desk.mjs'
import {inspectOffice,cellInputs} from '../src/office-intent.mjs'
import {unpack,repack,sha} from '../src/office-parts.mjs'
import {Store} from '../src/store.mjs'

function fixture(t){
  const tmp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'tc-cells-')),root=path.join(tmp,'展 览')
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  fs.mkdirSync(root)
  const dir=path.join(tmp,'db')
  const store=new Store(dir,root)
  store.select('local','demo')
  store.project(root)
  const c=store.begin('展项',[])
  c.turns[0].status='done';store.save(c)
  const thread=c.id,name='展板.pptx',book='样本.xlsx'
  const original=makeOffice({file_path:name,slides:['扉页','73','海风'].map(title=>({title}))}).bytes
  const src=path.join(root,name),data=path.join(root,book)
  fs.writeFileSync(src,original)
  const sheet='xl/worksheets/sheet1.xml'
  function write(n=73,what=''){
    const b=makeOffice({file_path:book,rows:[['海风',n,6]]}).bytes
    const parts=unpack(b)
    const value=Buffer.from(parts[sheet]).toString()
    if(what==='style')parts[sheet]=Buffer.from(value.replace('r="B1"','r="B1" s="1"'))
    if(what==='formula')parts[sheet]=Buffer.from(value.replace('<v>'+n+'</v>','<f>C1+67</f><v>'+n+'</v>'))
    if(what==='hidden')parts[sheet]=Buffer.from(value.replace('<row ','<row hidden="1" '))
    fs.writeFileSync(data,repack(parts))
  }
  write()
  const options={}
  let desk=new ReviewDesk(store,{signal:()=>options.on?.()})
  const call=(action,args={},target=name)=>desk.local({root,thread},{...args,action,name:target})
  function open(page=2,target){
    const {identity,view:{source,items},prior,priorRevision}=call('open',{page},target)
    return {identity,source,page,key:items.find(o=>o.edit==='replace').key,prior,priorRevision}
  }
  function bind(page,cell){
    const a={...open(page),cell,book}
    const d=call('cellValue',a)
    assert(d.match)
    call('bindCell',{...a,version:d.version})
  }
  function review(){
    const a=open()
    const d=call('cellValue',{...a,book,cell:'B1'})
    assert.equal(d.match,false)
    const picked=call('begin',{...a,pinned:a.key})
    return call('preview',{...picked,draft:{edit:'replace',key:a.key,text:d.text,binding:d.ref}})
  }
  const states=(target)=>call('checkCells',open(1,target),target).rows.map(row=>[row.page,row.state]).sort()
  return {root,dir,store,c,src,name,original,book,data,options,write,review,call,open,bind,states,
    restart(){desk=new ReviewDesk(new Store(dir,root))}}
}

test('a declared cell has page-level impact, no dependency is guessed by matching plain text',t=>{
  const f=fixture(t)
  f.bind(2,'B1');f.bind(3,'A1')
  assert.deepEqual(f.states(),[[2,'same'],[3,'same']])
  f.restart()
  f.write(73,'style')
  assert.deepEqual(f.states(),[[2,'style'],[3,'other']])
  f.write(73,'formula')
  assert.deepEqual(f.states(),[[2,'formula'],[3,'other']])
  assert.throws(f.review,/公式/)
  f.write(73,'hidden')
  assert.deepEqual(f.states(),[[2,'unknown'],[3,'unknown']])
  f.write(88)
  assert.deepEqual(f.states(),[[2,'data'],[3,'other']])
  const p=f.review()
  assert.equal(p.diff.before,'73')
  assert.equal(p.diff.after,'88')
  assert.throws(()=>f.call('share',p),/电脑/)
  assert(!p.shareable)
  const done=f.call('accept',p)
  assert.equal(done.state,'verified')
  const buf=fs.readFileSync(path.join(f.root,done.relative))
  assert.equal(done.receipt.sha256,sha(buf))
  assert.equal(sha(fs.readFileSync(f.src)),sha(f.original))
  const old=unpack(f.original),out=unpack(buf)
  assert.deepEqual(Object.keys(old).filter(key=>sha(old[key])!==sha(out[key])),['ppt/slides/slide2.xml'])
  assert.equal(inspectOffice(buf,'pptx',2).items.find(o=>o.key===p.key).text,'88')
  assert.deepEqual(f.states(done.relative),[[2,'same'],[3,'other']])
  assert.deepEqual(f.states(),[[2,'data'],[3,'other']])
  f.write(90)
  assert.deepEqual(f.states(done.relative),[[2,'data'],[3,'other']])
  const rows=f.call('checkCells',f.open()).rows
  f.call('unlinkCell',{...f.open(),version:rows[0].version})
  assert.throws(()=>f.call('unlinkCell',{...f.open(),version:rows[0].version}))
  assert.equal(f.states().length,1)
  assert.equal(f.states(done.relative).length,2)
})

test('a second save, a replacement or a late edit at commit invalidates the old preview',t=>{
  const f=fixture(t)
  f.bind(2,'B1');f.write(91)
  const a=f.review()
  f.write(92)
  assert.throws(()=>f.call('accept',a),/数据来源/)
  const stale=f.call('open',{page:2}).review
  assert(stale.stale&&stale.staleCell)
  f.call('cancel',a)
  assert(!fs.existsSync(path.join(f.root,a.relative)))
  const b=f.review()
  const file=path.join(f.store.dir(f.c.id),'review-lock.json')
  f.options.on=()=>{
    if(JSON.parse(fs.readFileSync(file)).state==='writing')f.write(93)
  }
  const result=f.call('accept',b)
  assert.equal(result.state,'unknown')
  assert(!fs.existsSync(path.join(f.root,b.relative)))
  assert.equal(sha(fs.readFileSync(f.src)),sha(f.original))
})

test('link preview binds the real cell and never accepts a supplied replacement, outside path or truncated text',t=>{
  const f=fixture(t)
  const a=f.open()
  const probe=book=>f.call('cellValue',{...a,book,cell:'B1'})
  assert.throws(()=>probe('../x.xlsx'))
  assert.throws(()=>probe(f.data))
  assert.throws(()=>probe(f.name))
  const d=probe(f.book)
  f.write(81)
  assert.throws(()=>f.call('bindCell',{...a,book:f.book,cell:'B1',version:d.version}))
  const picked=f.call('begin',{...a,pinned:a.key})
  const preview=(binding,text)=>f.call('preview',{...picked,draft:{key:a.key,edit:'replace',binding,text}})
  assert.throws(()=>preview(d.ref,'81'))
  assert.throws(()=>preview(probe(f.book).ref,'82'))
  assert.throws(()=>preview({...probe(f.book).ref,cell:'C1'},'81'))
  const b=makeOffice({file_path:'test.xlsx',rows:[['文'.repeat(126),'a'.repeat(303),'003']]}).bytes
  const cells=cellInputs(b,new Set(['A1','B1','C1']))
  assert.equal(cells.get('A1').text.length,126)
  assert.equal(cells.get('B1').text,null)
  assert.equal(cells.get('C1').text,'003')
})

test('a recoverable review includes cell references; no sheet is followed when a chat changes projects',t=>{
  const f=fixture(t)
  f.bind(2,'B1')
  const ticket=f.store.bin.move(f.c.id,[])
  assert.throws(()=>f.states())
  const restored=f.store.bin.restore(ticket)
  assert.deepEqual(f.states(),[[2,'same']])
  const other=path.join(f.root,'other')
  fs.mkdirSync(other)
  fs.copyFileSync(f.src,path.join(other,f.name))
  restored.project=other
  f.store.save(restored)
  const desk=new ReviewDesk(f.store)
  const run=(action,data={})=>desk.local({root:other,thread:f.c.id},{name:f.name,action,...data})
  const {view,identity}=run('open')
  assert.deepEqual(run('cellList',{source:view.source,identity}),{rows:[]})
})

test('an explicit check shows exactly the affected objects and protects the reviewed values from a later edit',t=>{
  const f=fixture(t)
  const slides=['73','73','73'].map(title=>({title}))
  fs.writeFileSync(f.src,makeOffice({file_path:f.name,slides}).bytes)
  f.bind(3,'B1');f.bind(1,'B1')
  f.write(81)
  f.restart()
  const a=f.open(1)
  const cached=f.call('cellList',a).rows
  assert.equal(cached.length,2)
  assert(cached.every(row=>!row.delta&&!row.state))
  const list=f.call('checkCells',a).rows
  assert.deepEqual(list.map(r=>[r.page,r.state,r.delta?.before,r.delta?.after]),[[3,'data','73','81'],[1,'data','73','81']])
  const [third,first]=list
  assert.notEqual(first.delta.version,third.delta.version)
  const look=checked=>f.call('cellValue',{...a,book:f.book,cell:'B1',checked})
  assert.throws(()=>look(third.delta.version),/数据来源/)
  assert.equal(look(first.delta.version).text,'81')
  assert.throws(()=>look(''),/数据来源/)
  f.write(83)
  assert.throws(()=>look(first.delta.version),/数据来源/)
  assert.equal(f.call('checkCells',a).rows[1].delta.after,'83')
  // Inserting a slide must not reassign an old page/object to a different one.
  fs.writeFileSync(f.src,makeOffice({file_path:f.name,slides:[{title:'插页'},...slides]}).bytes)
  assert.throws(()=>f.call('checkCells',a))
  const after=f.call('checkCells',f.open(1)).rows
  assert(after.every(row=>row.state==='slideChanged'&&!row.current&&!row.delta))
})

test('unknown, protected, secret-like, unavailable and formula cells never disclose a proposed replacement',t=>{
  const f=fixture(t)
  f.bind(3,'A1');f.bind(2,'B1')
  const a=f.open()
  const check=()=>f.call('checkCells',a).rows
  f.write(99,'formula')
  assert.equal(check()[1].state,'formula')
  assert(!check()[1].delta)
  const marker='api_key='+'x'.repeat(25)
  const parts=unpack(makeOffice({file_path:f.book,rows:[['DEMO',79]]}).bytes)
  const part='xl/worksheets/sheet1.xml'
  parts[part]=Buffer.from(Buffer.from(parts[part]).toString().replace('DEMO',marker))
  fs.writeFileSync(f.data,repack(parts))
  const rows=check()
  assert.equal(rows[0].state,'unknown')
  assert(!JSON.stringify(rows).includes(marker))
  assert.deepEqual([rows[1].delta.before,rows[1].delta.after],['73','79'])
  f.write(79,'hidden')
  assert(check().every(r=>r.state==='unknown'&&!r.delta))
  f.write(79,'style')
  const lock=path.join(f.root,'~$'+f.book)
  fs.writeFileSync(lock,'editing')
  assert(check().every(r=>r.state==='unknown'&&!r.delta))
  fs.unlinkSync(lock)
  fs.renameSync(f.data,f.data+'.missing')
  assert(check().every(r=>r.state==='unknown'&&!r.delta))
  assert.equal(f.call('cellList',a).rows.length,2)
})

test('changing one font shared by selected cells only flags the cells that use that font',()=>{
  const styles=options=>{
    const map=cellInputs(linkedBook(73,options),new Set(['B1','C1']))
    return ['B1','C1'].map(id=>map.get(id).style)
  }
  const color='FFFF2C11'
  const before=styles(),after=styles({color})
  assert.equal(before[0],after[0],'B1 uses a separate font')
  assert.notEqual(before[1],after[1])
  const shared=styles({shared:true}),both=styles({shared:true,color})
  assert.notEqual(shared[0],both[0])
  assert.notEqual(shared[1],both[1])
})
