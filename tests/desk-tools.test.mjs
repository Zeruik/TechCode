import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {desktopShortcuts,LocalTools,launchId,launchArg,shortcutName} from '../src/desk-registry.mjs'
import {DeskBatch,checkedFolder} from '../src/desk-batch.mjs'
import {propose,describe,parseRows,outputBytes,hash,tryTemplate} from '../src/desk-templates.mjs'
import {unpack} from '../src/office-parts.mjs'
import {protectData} from '../src/paths.mjs'

function home(t){
  const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'tc-quick-')))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const folder=name=>{const d=path.join(root,name);fs.mkdirSync(d);return d}
  const desktop=folder('重定向 桌面'),dir=folder('工具 数据'),from=folder('清单 源'),to=folder('输出')
  const shortcuts=desktopShortcuts({desktop:()=>desktop,exe:path.join(root,'应用 程序.exe'),
    read:p=>JSON.parse(fs.readFileSync(p)),create:(p,spec)=>{fs.writeFileSync(p,JSON.stringify(spec));return true},icon:a=>a.icon+'.ico'})
  const registry=(busy)=>new LocalTools({dir,shortcuts,busy})
  const items=(kind='table')=>{
    const spec={id:randomUUID(),rev:randomUUID(),kind}
    return custom=>new DeskBatch({spec,dir,...custom})
  }
  return {root,dir,desktop,registry,from,to,items}
}
const create={...describe('photos'),intent:'create',confirmed:true,shortcut:true}

test('quick app recipe is declarative, explicit, versioned, locally reversible and pinned to one launcher',t=>{
  const {desktop,registry}=home(t)
  assert.deepEqual(propose('备份照片，再建一个 CSV 转表工具和一份本地清单').map(x=>x.kind),['photos','table','list'])
  assert.deepEqual(propose('运行命令，改系统'),[])
  assert.throws(()=>describe('__proto__'))
  const r=registry()
  assert.throws(()=>r.update({...create,confirmed:false}))
  assert.throws(()=>r.update({...create,name:'..\\a'}))
  const a=r.update(create)
  const file=path.join(desktop,shortcutName(a.name))
  assert.equal(launchId([JSON.parse(fs.readFileSync(file)).args]),a.id)
  assert.equal(launchId([launchArg(a.id)+' & x']),false)
  assert.equal(launchId([launchArg(a.id),launchArg(a.id)]),false)
  assert.equal(launchId(['--other']),null)
  assert.throws(()=>r.update(create),/同名/)
  const update={...a,intent:'update',confirmed:true,name:'合成表',kind:'table',icon:'table'}
  assert.throws(()=>r.update(update),/确认新的/)
  const approved={...update,acceptKind:'table'}
  assert.throws(()=>registry(()=>true).update(approved),/正在使用/)
  const b=r.update(approved)
  assert.equal(fs.existsSync(file),false)
  assert.equal(b.id,a.id)
  assert.equal(b.generation,2)
  assert.notEqual(b.rev,a.rev)
  assert.throws(()=>r.update(approved),/改变/)
  const c=r.update({...b,intent:'rollback',confirmed:true,acceptKind:'photos'})
  assert.equal(c.kind,'photos')
  assert.ok(fs.existsSync(file))
  fs.unlinkSync(file)
  const d=r.update({...c,intent:'update',confirmed:true})
  assert.ok(fs.existsSync(file))
  const e=r.update({...d,intent:'remove',confirmed:true})
  assert.equal(fs.existsSync(file),false)
  assert.throws(()=>registry().open(a.id),/移除/)
  const f=registry().update({...e,intent:'restore',confirmed:true,shortcut:false})
  assert.equal(registry().open(f.id).generation,6)
  assert.equal(fs.existsSync(file),false)
})

test('desktop shortcut never overwrites a collision and removal preserves an independently changed file',t=>{
  const {desktop,registry}=home(t)
  const file=path.join(desktop,shortcutName(create.name))
  fs.writeFileSync(file,'user')
  const r=registry()
  assert.throws(()=>r.update(create),/同名/)
  assert.equal(fs.readFileSync(file,'utf8'),'user')
  assert.equal(r.list().length,0)
  fs.unlinkSync(file)
  const a=r.update(create)
  const x=JSON.parse(fs.readFileSync(file))
  fs.writeFileSync(file,JSON.stringify({...x,description:'user note'}))
  assert.throws(()=>r.update({...a,intent:'update',confirmed:true}),/改变/)
  assert.equal(r.update({...a,intent:'remove',confirmed:true}).retained,true)
  assert.equal(JSON.parse(fs.readFileSync(file)).description,'user note')
})

test('offline templates handle quoted CSV, formula text, malformed images and strict bounds',()=>{
  for(const k of ['photos','table','list'])assert.ok(tryTemplate(k).length>10)
  const bytes=Buffer.from('\ufeff编号,名称,备注\r\n001,"上海,\n""花""",=1+2\r\n')
  assert.deepEqual(parseRows(bytes),[['编号','名称','备注'],['001','上海,\n"花"','=1+2']])
  const out=()=>outputBytes('table','表.CSV',bytes)
  const xml=unpack(out())['xl/worksheets/sheet1.xml'].toString()
  assert.doesNotMatch(xml,/<f[ >]/)
  assert.match(xml,/001/)
  assert.match(xml,/=1\+2/)
  assert.equal(hash(out()),hash(out()))
  for(const seed of ['','不,合"法','"未闭合','"a"b','0\n'.repeat(501),','.repeat(100),Buffer.from([255])])
    assert.throws(()=>parseRows(Buffer.from(seed)))
  for(const suffix of ['png','jpg','jpeg'])assert.throws(()=>outputBytes('photos','a.'+suffix,Buffer.from('wrong')),/图片/)
})

test('30-item batch stops at a safe boundary, reopens, skips verified outputs, retries only failures',async t=>{
  const {from,to,items}=home(t)
  const createJob=items()
  const csv=i=>path.join(from,'文件 '+String(i).padStart(2,'0')+'.csv')
  for(let i=1;i<=30;i++)fs.writeFileSync(csv(i),i===7?'"bad':'名称,编号\n观察'+i+','+i)
  const job=createJob({notify:state=>{if(state.rows.filter(x=>x.status==='verified').length===2)job.stop()}})
  const p=await job.preview(from,to)
  assert.equal(p.rows.length,30)
  assert.deepEqual(fs.readdirSync(to),[])
  const partial=await job.run(p.rev)
  assert.equal(partial.stopped,true)
  const good=partial.rows.filter(x=>x.status==='verified')
  assert.equal(good.length,2)
  const target=path.join(to,good[0].dest),before=fs.statSync(target,{bigint:true})
  await assert.rejects(()=>job.run(p.rev))
  const fresh=createJob()
  const after=await fresh.run((await fresh.preview(from,to)).rev)
  assert.equal(after.rows.filter(x=>x.status==='verified').length,29)
  assert.equal(after.rows[6].status,'failed')
  fs.writeFileSync(csv(7),'repaired')
  const next=await fresh.preview(from,to)
  assert.deepEqual(next.rows.filter(r=>r.status==='ready').map(r=>r.name),['文件 07.csv'])
  assert.ok((await fresh.run(next.rev)).rows.every(r=>r.status==='verified'))
  assert.equal(fs.statSync(target,{bigint:true}).mtimeNs,before.mtimeNs)
  assert.equal(fs.readdirSync(from).length,30)
  fs.unlinkSync(target)
  assert.equal((await fresh.preview(from,to)).rows[0].status,'blocked')
})

test('close prompt holds subsequent writes, returning resumes, confirming releases the pending stop',async t=>{
  const {from,to,items}=home(t)
  for(const name of ['a.csv','b.csv','c.csv'])fs.writeFileSync(path.join(from,name),'a,b')
  const job=items()({notify:()=>{job.hold()}})
  const started=job.run((await job.preview(from,to)).rev)
  assert.equal(job.hold(),true)
  await new Promise(r=>setTimeout(r,60))
  assert.deepEqual(fs.readdirSync(to),[])
  job.resume()
  for(let n=0;n<100&&!job.suspended;n++)await new Promise(r=>setTimeout(r,10))
  assert.ok(job.suspended)
  job.stop()
  const result=await started
  assert.equal(result.stopped,true)
  assert.deepEqual(result.rows.map(x=>x.status),['verified','ready','ready'])
})

test('lost write acknowledgement is checked against bytes, missing and altered results are not silently replaced',async t=>{
  const {from,to,items}=home(t)
  fs.writeFileSync(path.join(from,'名字.csv'),'a,b')
  const createJob=items()
  const j=createJob({write:(dest,bytes)=>{fs.writeFileSync(dest,bytes,{flag:'wx'});throw Error('lost')}})
  const done=await j.run((await j.preview(from,to)).rev)
  assert.equal(done.rows[0].status,'check')
  const fresh=createJob()
  assert.equal((await fresh.preview(from,to)).rows[0].status,'verified')
  const target=path.join(to,done.rows[0].dest)
  fs.writeFileSync(target,'other')
  const p=await fresh.preview(from,to)
  assert.equal(p.rows[0].status,'blocked')
  await fresh.run(p.rev)
  assert.equal(fs.readFileSync(target,'utf8'),'other')
})

test('changed input, link, revoked preview and protected profile cannot be processed',async t=>{
  const {dir,root,from,to,items}=home(t)
  protectData(dir)
  assert.throws(()=>checkedFolder(dir))
  const ref=path.join(root,'alias')
  fs.symlinkSync(from,ref,'junction')
  assert.throws(()=>checkedFolder(ref))
  const src=path.join(from,'test.csv')
  fs.writeFileSync(src,'1')
  const job=items()()
  const preview=await job.preview(from,to)
  fs.writeFileSync(src,'changed')
  assert.equal((await job.run(preview.rev)).rows[0].status,'failed')
  const more=await job.preview(from,to)
  job.valid=()=>false
  await assert.rejects(()=>job.run(more.rev))
  fs.linkSync(src,path.join(from,'copy.csv'))
  const manifest=items('list')()
  assert.ok((await manifest.preview(from,to)).rows.every(r=>r.status==='failed'))
  assert.deepEqual(fs.readdirSync(to),[])
})
