import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {unpack,repack,sha} from '../src/office-parts.mjs'
import {inspectOffice,renderOffice,verifyOffice} from '../src/office-intent.mjs'
import {layoutRule,layoutSurvey,surveyPlan} from '../src/slide-recipe.mjs'
import {ReviewDesk} from '../src/review-desk.mjs'
import {deck} from './layout-deck.mjs'

test('layout survey isolates one eligible, unclipped photograph and explains every exception',()=>{
  const rule=layoutRule({axis:'x',ppm:33000,raw:'ignored'},randomUUID())
  assert.equal(Object.hasOwn(rule,'raw'),false)
  const doc=inspectOffice(deck(),'pptx')
  const {start,version,rows}=layoutSurvey(doc,rule,1)
  assert.deepEqual(rows.map(v=>v.why||v.page),[1,2,'absent','locked','shape','text','shape','many','bounds','small',11,12])
  const preview=pages=>surveyPlan(doc,rule,{start,version,pages})
  for(const pages of [[],[1,3],[2,2],[11,2],[1,13],[-1],['2'],[1.5]])assert.throws(()=>preview(pages))
  assert.throws(()=>surveyPlan(doc,{...rule,ppm:-1},{start,version,pages:[1]}))
  const plan=preview([1,2,12])
  const {bytes,verified}=renderOffice(doc,plan)
  assert.deepEqual(verified.checked.map(r=>r.page),[1,2,12])
  const after=unpack(bytes)
  const altered=Object.keys(after).filter(name=>!Buffer.from(after[name]).equals(doc.parts[name]))
  assert.deepEqual(altered.sort(),[1,12,2].map(n=>'ppt/slides/slide'+n+'.xml'))
  for(const row of plan.diff.series){
    const p='ppt/slides/slide'+row.page+'.xml'
    const expected=doc.parts[p].toString().replace('x="'+row.before+'"','x="'+row.after+'"')
    assert.equal(after[p].toString(),expected)
  }
  const badCopy=renderOffice(doc,preview([1,12])).bytes
  assert.throws(()=>verifyOffice(doc,plan,badCopy))
  assert.throws(()=>layoutRule({...rule,ppm:0},randomUUID()))
  assert.throws(()=>layoutRule({...rule,ppm:250001},randomUUID()))
})

function setup(t){
  const base=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'tc-positions-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  const root=path.join(base,'A'),other=path.join(base,'B')
  for(const dir of [root,other])fs.mkdirSync(dir)
  let desk=new ReviewDesk({base})
  let name='示范.pptx',open
  const call=(action,args={},folder=root)=>desk.local({root:folder},{action,name,...args})
  function choose(leaf,bytes){
    name=leaf
    fs.writeFileSync(path.join(root,name),bytes)
    open=call('open')
    return {identity:open.identity,source:open.view.source,page:1,prior:open.prior,priorRevision:open.priorRevision}
  }
  const start=choose(name,deck(['square']))
  const key='256/7'
  const pick=call('begin',{...start,pinned:key})
  const preview=call('preview',{...pick,draft:{key,edit:'move',instruction:'右移 5 mm'}})
  const saved=call('saveLayout',{...preview,rev:null})
  assert.deepEqual(Object.keys(saved),['v','axis','ppm','rev'])
  assert.equal(call('getLayout',{},other),null)
  assert.equal(saved.ppm,14764)
  assert.throws(()=>call('saveLayout',{...preview,rev:null}))
  call('cancel',preview)
  const original=deck(undefined,{fourThree:true})
  const ref=choose('未见.pptx',original)
  const q={...ref,rev:saved.rev,start:1}
  const {version,rows}=call('survey',q)
  assert.equal(rows[0].after-rows[0].before,135000)
  const body={...q,selection:{start:1,version,pages:[1,2,11,12]}}
  assert.throws(()=>call('layoutPreview',{...body,rev:null}))
  const p=call('layoutPreview',body)
  assert.throws(()=>call('layoutPreview',body))
  assert.equal(p.shareable,false)
  assert.equal(p.diff.series.length,4)
  assert.throws(()=>call('share',p))
  assert.throws(()=>call('preview',{...p,draft:{key,edit:'move',instruction:'右移 10 mm'}}))
  const output=path.join(root,p.relative)
  assert(!fs.existsSync(output))
  return {call,root,p,output,original,saved,name,restart:()=>{desk=new ReviewDesk({base})}}
}
test('a demonstrated movement scales to a different deck and is saved separately only after local confirmation',t=>{
  const {call,root,p,output,original,name,restart}=setup(t)
  restart()
  const again=call('open').review
  assert.equal(again.version,p.version)
  assert(!fs.existsSync(output))
  const accepted=call('accept',again)
  assert.equal(accepted.state,'verified')
  assert.equal(sha(fs.readFileSync(output)),accepted.receipt.sha256)
  assert.equal(accepted.receipt.checked.length,4)
  assert.deepEqual(fs.readFileSync(path.join(root,name)),original)
  assert.throws(()=>call('accept',again))
})
test('a revoked layout blocks a stale confirmation without leaking data to another project',t=>{
  const {call,saved,p,output}=setup(t)
  assert.throws(()=>call('removeLayout',{rev:null}))
  const revised=call('saveLayout',{rev:saved.rev,ppm:-2000})
  assert.equal(revised.axis,'x')
  assert.throws(()=>call('accept',p))
  assert.equal(call('open').review.staleRule,true)
  call('removeLayout',{rev:revised.rev})
  assert.equal(call('getLayout'),null)
  assert.throws(()=>call('accept',p))
  assert.equal(call('cancel',p).state,'cancelled')
  assert(!fs.existsSync(output))
})
test('no late write if the rule is withdrawn while the decision is being committed',t=>{
  const {call,saved,p,output,root}=setup(t)
  const base=path.dirname(root),review=new ReviewDesk({base},{signal:()=>{if(call('getLayout'))call('removeLayout',{rev:saved.rev})}})
  const r=review.local({root},{...p,name:'未见.pptx',action:'accept'})
  assert.equal(r.state,'unknown')
  assert(!fs.existsSync(output))
})

test('a picture with an active, padded or unknown move or selection lock is never offered for a batch move',()=>{
  const rule=layoutRule({axis:'x',ppm:33000},randomUUID())
  for(const [lock,editable] of [['noMove="1"',false],['noMove=" true "',false],['noMove="unknown"',false],
    ['noSelect="true"',false],['noMove="false" noSelect="0"',true],['noChangeAspect="1"',true]]){
    const parts=unpack(deck(['lock'])),file='ppt/slides/slide1.xml'
    parts[file]=Buffer.from(parts[file].toString().replace('noMove="1"',lock))
    const doc=inspectOffice(repack(parts),'pptx')
    const picture=doc.view.items.find(row=>row.kind==='picture')
    assert.equal(!!picture.edit,editable,lock)
    assert.equal(layoutSurvey(doc,rule,1).rows[0].why,editable?undefined:'locked',lock)
  }
})

test('an inset or expanded destination rectangle cannot expose the complete original in a thumbnail or automatic slide rule',()=>{
  const rule=layoutRule({axis:'x',ppm:33000},randomUUID())
  for(const [attrs,visible] of [['',true],['r="0%"',true],['l="-20000"',false],['t="3%"',false]]){
    const parts=unpack(deck(['square'])),file='ppt/slides/slide1.xml'
    parts[file]=Buffer.from(parts[file].toString().replace('<a:fillRect/>','<a:fillRect '+attrs+'/>'))
    let reads=0
    const doc=inspectOffice(repack(parts),'pptx',1,()=>{reads++;return 'bitmap'})
    assert.equal(reads,Number(visible),attrs)
    const pic=doc.view.items.find(r=>r.kind==='picture')
    assert.equal(!!pic.thumb,visible)
    assert.equal(pic.edit,'move')
    assert.equal(layoutSurvey(doc,rule,1).rows[0].why,visible?undefined:'shape')
  }
})

test('text editing honours both edit and selection locks without treating an aspect lock as a text restriction',()=>{
  for(const [flag,allowed] of [['noTextEdit=" true "',false],['noTextEdit="unknown"',false],
    ['noSelect="1"',false],['noTextEdit="false" noSelect="0"',true],['noChangeAspect="1"',true]]){
    const parts=unpack(deck(['none'])),file='ppt/slides/slide1.xml'
    parts[file]=Buffer.from(parts[file].toString().replace('<p:cNvSpPr txBox="1"/>',
      '<p:cNvSpPr txBox="1"><a:spLocks '+flag+'/></p:cNvSpPr>'))
    const row=inspectOffice(repack(parts),'pptx').view.items.find(r=>r.kind==='text')
    assert.ok(row?.text)
    assert.equal(row.edit,allowed?'replace':undefined,flag)
  }
})
