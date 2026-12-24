import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {ReviewDesk} from '../src/review-desk.mjs'
import {slideRequest,slideTarget} from '../src/slide-request.mjs'
import {runAgent} from '../src/framework.mjs'
import assert from 'node:assert/strict'
import {makeOffice} from '../src/create-office.mjs'
import {unpack,sha,repack} from '../src/office-parts.mjs'
import {inspectOffice,previewOffice,renderOffice,verifyOffice,parseMove} from '../src/office-intent.mjs'

import {change,deck,p2,request,sample} from './picture-fixture.mjs'
test('an unambiguous move offers a local review without tools or model access',async()=>{
  const ctx={project:'demo',prompt:request}
  const req=slideRequest(ctx)
  assert.deepEqual(req,{name:'海岸样稿.pptx',page:2,rank:1,id:'7',instruction:'右移5毫米'})
  const events=[]
  await runAgent({...ctx,controller:new AbortController(),emit:e=>events.push(e),request:()=>assert.fail('model request')})
  assert.deepEqual(events.map(e=>e.type),['session','intentDraft','text'])
  assert.match(events.at(-1).delta,/还没有写入文件/)
  for(const more of [{chatOnly:true},{plan:true},{files:['sample']},{timer:{}},{goal:{}},{worker:'x'},{mediaInput:[{}]}])
    assert.equal(slideRequest({...ctx,...more}),null)
  for(const prompt of ['把../演示.pptx第2页的图片右移5mm','把演示.pptx第2、3页的图片右移5mm',
    '演示.pptx第2页的图片左移5mm又右移5mm','请把演示.pptx第2页和另存.pptx第3页的图片右移5mm',
    '请把演示.pptx第2页的图片左移0mm','如何把演示.pptx的第2页图片右移5mm？'])
    assert.equal(slideRequest({project:'sample',prompt}),null,prompt)
  const {view}=inspectOffice(repack(sample()),'pptx',2)
  assert.equal(slideTarget(view,req),'257/7')
  for(const conflicting of [{rank:2},{page:1},{id:'8'},{rank:undefined,id:undefined}])
    assert.throws(()=>slideTarget(view,{...req,...conflicting}),/图片/)
})
test('chat → explicit desktop preview → separate approval, double clicks stay on one reviewed copy',t=>{
  const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'tc-slide-offer-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const thread='thread',name='海岸样稿.pptx',file=path.join(root,name),raw=repack(sample())
  fs.writeFileSync(file,raw)
  const turn={id:'turn',prompt:request,status:'done',intentDraft:true}
  const desk=new ReviewDesk({history:new Map([[thread,{project:root}]]),dir:()=>root,get:()=>({project:root,turns:[turn]})})
  const call=(action,data={})=>desk.local({root,thread},{action,name,page:2,...data})
  assert.throws(()=>call('fromTurn',{turn:'wrong'}))
  turn.status='stopped'
  assert.throws(()=>call('fromTurn',{turn:'turn'}))
  turn.status='done'
  const open=()=>call('fromTurn',{turn:'turn',name:'ignored.pptx',page:3})
  const info=open()
  assert.equal(info.name,name)
  assert.equal(info.page,2)
  assert.deepEqual(open(),info)
  const {review}=call('open')
  assert.equal(review.key,'257/7')
  assert.equal(review.state,'preview')
  assert.equal(review.revision,1)
  assert.equal(fs.readdirSync(root).filter(f=>f.endsWith('.pptx')).length,1)
  const approved=call('accept',review)
  assert.equal(approved.state,'verified')
  const copied=fs.readFileSync(path.join(root,approved.relative))
  assert.equal(unpack(copied)[p2].toString(),unpack(raw)[p2].toString().replace('x="1440000"','x="1620000"'))
  assert.deepEqual(fs.readFileSync(file),raw)
  assert.deepEqual(open(),info)
  assert.equal(call('open').review.state,'verified')
  assert.equal(fs.readdirSync(root).filter(f=>f.endsWith('.pptx')).length,2)
})
function preview(doc,key,extra={}){
  const row=doc.items.find(r=>r.key===key)
  return previewOffice(doc,{source:doc.view.source,page:doc.view.page,key,edit:row?.edit,instruction:'只把第 2 页这张图右移 5 mm，标题别动。',...extra})
}
test('select image by immutable shape and presentation ID, preserve the other identically named image and all other bytes',()=>{
  const parts=sample(),raw=repack(parts),doc=inspectOffice(raw,'pptx',2)
  const plan=preview(doc,'257/7'),result=renderOffice(doc,plan)
  assert.equal(plan.diff.before,1440000)
  assert.equal(plan.diff.after,1620000)
  assert.equal(result.verified.unchanged,Object.keys(parts).length-1)
  assert.equal(unpack(result.bytes)[p2].toString(),parts[p2].toString().replace('x="1440000"','x="1620000"'))
  assert.equal(sha(raw),doc.view.source)
  assert.throws(()=>verifyOffice(doc,plan,renderOffice(doc,preview(doc,'257/8')).bytes))
  for(const [f,a,b] of [[p2,'Board','board'],[p2,'4000000','4040000'],[deck,'12192000','13192000'],['ppt/slides/slide1.xml','<a:t>A','<a:t>D']]){
    const attacked=unpack(result.bytes)
    change(attacked,f,a,b)
    assert.throws(()=>verifyOffice(doc,plan,repack(attacked)))
  }
  assert.throws(()=>preview(doc,'257/7',{source:result.verified.sha256}))
  assert.throws(()=>preview(doc,'257/7',{instruction:'把第3页图片左移1mm'}))
  assert.throws(()=>preview(doc,'257/7',{instruction:'左移45mm'}))
  assert.throws(()=>preview(doc,'257/7',{instruction:'右移110mm'}))
  assert.throws(()=>parseMove('右移 5 mm，另改标题',2))
})
test('presentation order, ambiguous IDs, hidden targets and external images',()=>{
  const parts=sample()
  change(parts,deck,/(<p:sldId id="256"[^>]*>)(<p:sldId id="257"[^>]*>)/,'$2$1')
  assert.ok(inspectOffice(repack(parts),'pptx',1).items.some(s=>s.key==='257/7'))
  change(parts,p2,'id="7"','id="7" hidden="1"')
  assert.throws(()=>preview(inspectOffice(repack(parts),'pptx',1),'257/7',{instruction:'右移5mm'}))
  change(parts,p2,'id="8"','id="7"')
  assert.throws(()=>inspectOffice(repack(parts),'pptx',1))
  change(parts,'ppt/slides/_rels/slide2.xml.rels','Target="../media','TargetMode="External" Target="../media')
  assert.throws(()=>unpack(repack(parts)))
})
test('a single shared object owns its thumbnail budget even beyond image eight',()=>{
  const parts=sample()
  const xml=parts[p2].toString()
  const first=xml.match(/<p:pic>[\s\S]*?<\/p:pic>/)[0]
  const extra=Array.from({length:7},(_,i)=>first.replace('id="7"','id="'+(i+9)+'"')).join('')
  change(parts,p2,'</p:spTree>',extra+'</p:spTree>')
  const raw=repack(parts)
  let calls=0
  const thumb=()=>{calls++;return 'decoded'}
  const desk=inspectOffice(raw,'pptx',2,thumb).view.items
  assert.equal(calls,8)
  assert.equal(desk.filter(r=>r.thumb).length,8)
  calls=0
  const peer=inspectOffice(raw,'pptx',2,thumb,'257/15').view.items
  assert.equal(calls,1)
  assert.deepEqual(peer.filter(r=>r.thumb).map(r=>r.key),['257/15'])
  calls=0
  inspectOffice(raw,'pptx',2,thumb,'257/404')
  assert.equal(calls,0)
  const clearer=inspectOffice(raw,'pptx',2,(_,full)=>full?'focus':'other',undefined,'257/15').view.items
  assert.equal(clearer.filter(r=>r.thumb).length,8)
  assert.deepEqual(clearer.filter(r=>r.thumb==='focus').map(r=>r.key),['257/15'])
  const pinned=inspectOffice(raw,'pptx',2,()=>1,'257/7','257/15').view.items
  assert.deepEqual(pinned.filter(r=>r.thumb).map(r=>r.key),['257/7'])
})
test('do not send original image crops, hidden shapes, off-slide names or hidden Word runs',()=>{
  const parts=sample()
  change(parts,p2,'<p:blipFill>','<p:blipFill><a:srcRect r="30000"/>')
  change(parts,p2,'id="8" name="card"','id="8" name="not-for-phone" hidden="1"')
  const cropped=inspectOffice(repack(parts),'pptx',2,()=>{throw Error('should not decode')})
  assert.equal(cropped.view.items.find(r=>r.key==='257/7').edit,'move')
  assert.doesNotMatch(JSON.stringify(cropped.view),/not-for-phone|257\/8/)
  change(parts,p2,'r="30000"','l="0" t="0" r="0" b="0"')
  assert.equal(inspectOffice(repack(parts),'pptx',2,()=>'visible').view.items.find(r=>r.key==='257/7').thumb,'visible')
  change(parts,p2,'x="1440000"','x="-1440000"')
  assert.doesNotMatch(JSON.stringify(inspectOffice(repack(parts),'pptx',2).view),/257\/7/)
  const word=unpack(makeOffice({file_path:'a.docx',paragraphs:['before','not-for-phone','after']}).bytes)
  change(word,'word/document.xml',/(<w:t[^>]*>not-for-phone)/,'<w:rPr><w:vanish/></w:rPr>$1')
  const {view}=inspectOffice(repack(word),'docx')
  assert.deepEqual(view.items.map(r=>r.key),['p/1','p/3'])
  assert.doesNotMatch(JSON.stringify(view),/not-for-phone/)
})
test('replace one Word paragraph, preserve headings and other matching text, do not touch protected ranges',()=>{
  const raw=makeOffice({file_path:'a.docx',paragraphs:['相同','目标 🌅','相同']}).bytes
  const doc=inspectOffice(raw,'docx')
  const result=renderOffice(doc,preview(doc,'p/3',{text:'X&Y <OK>'}))
  assert.deepEqual(inspectOffice(result.bytes,'docx').items.map(r=>r.text),['相同','目标 🌅','X&Y <OK>'])
  const parts=unpack(raw)
  change(parts,'word/document.xml','<w:body>','<w:body><w:permStart w:id="1"/>')
  assert.throws(()=>inspectOffice(repack(parts),'docx'))
  assert.throws(()=>preview(doc,'p/3',{text:'\0'}))
})

test('formula, dependent values and text are distinct, unsupported expressions do not get applied',()=>{
  const sheet='xl/worksheets/sheet1.xml'
  const parts=unpack(makeOffice({file_path:'x.xlsx',rows:[['0002',2,3,5,10]]}).bytes)
  change(parts,sheet,'<v>5</v>','<f>B1+C1</f><v>5</v>')
  change(parts,sheet,'<v>10</v>','<f>D1*2</f><v>10</v>')
  const doc=inspectOffice(repack(parts),'xlsx')
  const plan=preview(doc,'cell/D1',{text:'=SUM(B1:C1)+3'})
  assert.deepEqual(plan.diff.related,['E1'])
  const result=renderOffice(doc,plan)
  const out=inspectOffice(result.bytes,'xlsx')
  assert.equal(out.items[0].text,'0002')
  assert.equal(out.items[3].text,'=SUM(B1:C1)+3')
  assert.equal(out.items[4].text,'=D1*2')
  assert.deepEqual(out.items.slice(3).map(s=>s.cached),['',''])
  for(const text of ['=E1/2','=SUM(A1:E1)','=B1+#REF!','=TODAY()','=x!B4','=B1|A1','=A1;A2','=SUM(A1)'])
    assert.throws(()=>preview(doc,'cell/D1',{text}))
  change(parts,'xl/workbook.xml','sheetId="1"','state="hidden" sheetId="1"')
  assert.throws(()=>inspectOffice(repack(parts),'xlsx'))
})

test('Excel distinguishes an empty writer placeholder from workbook restrictions; no stale cached amounts',()=>{
  const sh='xl/worksheets/sheet1.xml',bk='xl/workbook.xml'
  const parts=unpack(makeOffice({file_path:'a.xlsx',rows:[['0002',2,3,5,10,46025]]}).bytes)
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  parts['xl/sharedStrings.xml']=Buffer.from('<sst xmlns="'+ns+'"><si><t>0002</t></si><si><t>unreferenced</t></si></sst>')
  parts['xl/styles.xml']=Buffer.from('<styleSheet xmlns="'+ns+'"><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>')
  change(parts,sh,/<c r="A1".*?<\/c>/,'<c r="A1" t="s"><v>0</v></c>')
  change(parts,sh,'r="F1"','r="F1" s="1"')
  change(parts,sh,'<v>5</v>','<f>B1+C1</f><v>5</v>')
  change(parts,sh,'<v>10</v>','<f>D1*2</f><v>10</v>')
  change(parts,bk,'<sheets>','<workbookProtection/><sheets>')
  change(parts,bk,'</sheets>','</sheets><definedNames/>')
  const source=repack(parts),doc=inspectOffice(source,'xlsx')
  assert.equal(doc.view.items.at(-1).text,'2026-01-03')
  assert.equal(doc.view.items[0].text,'0002')
  assert.equal(doc.view.items[3].cached,'5')
  assert(!JSON.stringify(doc.view).includes('unreferenced'))
  for(const [part,key,value] of [
    [bk,'<workbookProtection/>','<workbookProtection lockStructure="1"/>'],
    [bk,'<definedNames/>','<definedNames><definedName name="Input">Data!$A$1</definedName></definedNames>'],
    [bk,'<definedNames/>','<externalReferences/>'],
    [sh,'<f>B1+C1','<f ref="D1" t="array">B1+C1'],
    [sh,'<f>B1+C1','<f>[Book1]Data!A1'],
    [sh,'<sheetData>','<sheetProtection sheet="1"/><sheetData>'],
    [sh,'<row r=','<row hidden="1" r=']
  ]){
    const altered=unpack(source)
    change(altered,part,key,value)
    assert.throws(()=>inspectOffice(repack(altered),'xlsx'),key)
  }
  const plan=preview(doc,'cell/D1',{text:'=SUM(B1:C1)+3'})
  const out=inspectOffice(renderOffice(doc,plan).bytes,'xlsx')
  assert.deepEqual(out.view.items.slice(3).map(item=>item.text),['=SUM(B1:C1)+3','=D1*2','2026-01-03'])
  assert.deepEqual(out.view.items.slice(3,5).map(item=>item.cached),['',''])
})

function moveReview(t){
  const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'tc-picture-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const name='展示.pptx', file=path.join(root,name)
  const parts=sample(),save=()=>fs.writeFileSync(file,repack(parts))
  save()
  const desk=new ReviewDesk({base:root})
  const call=(action,data={})=>desk.local({root},{action,name,page:2,...data})
  const o=call('open')
  const select=call('begin',{source:o.view.source,identity:o.identity,pinned:'257/7',prior:o.prior,priorRevision:o.priorRevision})
  const draft={key:select.pinned,edit:'move',instruction:'向右移动 5 mm'}
  const a=call('preview',{...select,draft})
  return {file,root,call,parts,save,draft,a}
}
const renew=o=>({task:o.review.task,revision:o.review.revision,source:o.view.source,identity:o.identity})
test('opening a verified copy resumes at the reviewed slide, but never reuses its badge after any change',t=>{
  const {call,root,a}=moveReview(t)
  const approved=call('accept',a)
  assert.equal(approved.state,'verified')
  const name=approved.relative
  const read=extra=>call('slide',{name,page:undefined,...extra})
  const before=read()
  assert.equal(before.view.page,2)
  assert.equal(before.view.source,approved.receipt.sha256)
  assert.equal(before.checked,'257/7')
  assert.equal(before.view.items.find(i=>i.key==='257/7').rect.x,1620000)
  assert.equal(read({page:1,source:before.view.source}).checked,null)
  assert.equal(read({name:'展示.pptx'}).checked,null)
  assert.equal(read({name:'展示.pptx'}).view.page,1)
  const file=path.join(root,name),parts=unpack(fs.readFileSync(file))
  change(parts,p2,'Board','Independent edit')
  fs.writeFileSync(file,repack(parts))
  assert.throws(()=>read({page:2,source:before.view.source}))
  assert.equal(read().checked,null)
  assert.equal(read().changed,true)
  assert.equal(read().view.page,1)
  assert.equal(call('open').review.changed,true)
})
test('a title edit needs an explicit new preview, never silently approves the old picture move',t=>{
  const {file,root,call,parts,save,draft,a}=moveReview(t)
  const b=call('preview',{...a,draft:{...draft,instruction:'右移 6 mm'}})
  assert.equal(b.previous,1)
  const choice=call('undo',b)
  assert.equal(choice.diff.after,1620000)
  change(parts,p2,'Board','Updated title')
  save()
  const fresh=sha(fs.readFileSync(file))
  assert.throws(()=>call('accept',choice))
  const re=call('open')
  assert.equal(re.review.stale,true)
  assert.equal(re.review.canRenew,true)
  assert.throws(()=>call('renew',{...renew(re),source:a.source}))
  const preview=call('renew',renew(re))
  assert.equal(preview.state,'preview')
  assert.equal(preview.source,fresh)
  assert.notEqual(preview.version,choice.version)
  assert.equal(preview.previous,0)
  assert.equal(fs.existsSync(path.join(root,preview.relative)),false)
  assert.throws(()=>call('renew',renew(re)))
  assert.throws(()=>call('accept',choice))
  assert.throws(()=>call('accept',{...preview,version:choice.version}))
  const copy=call('accept',preview)
  assert.equal(copy.state,'verified')
  assert.equal(sha(fs.readFileSync(file)),fresh)
  assert.equal(unpack(fs.readFileSync(path.join(root,copy.relative)))[p2].toString(),parts[p2].toString().replace('x="1440000"','x="1620000"'))
})
for(const changed of ['name','media','position','crop','order','changed-again']){
  test('a changed '+changed+' prevents a stale picture decision from following the new file',t=>{
    const {file,root,call,parts,save,a}=moveReview(t)
    if(changed==='name')change(parts,p2,'name="card"','name="updated"')
    if(changed==='media')parts['ppt/media/rect.png']=Buffer.of(91,2)
    if(changed==='position')change(parts,p2,'x="1440000"','x="1450000"')
    if(changed==='crop')change(parts,p2,'</p:blipFill>','<a:srcRect t="20000"/></p:blipFill>')
    if(changed==='order')change(parts,p2,'id="7"','id="19"')
    if(changed==='changed-again')change(parts,p2,'Board','Updated')
    save()
    const re=call('open')
    if(changed==='changed-again'){
      change(parts,p2,'Updated','Updated again')
      save()
    }else assert.equal(re.review.canRenew,false)
    assert.throws(()=>call('renew',renew(re)))
    assert.throws(()=>call('accept',a))
    assert.equal(fs.existsSync(path.join(root,a.relative)),false)
    assert.equal(fs.existsSync(file),true)
  })
}
test('detected Office owner files block acceptance even after the preview',t=>{
  const {root,call,a}=moveReview(t)
  for(const name of ['~$展示.pptx','.~lock.展示.pptx#']){
    const owner=path.join(root,name)
    fs.writeFileSync(owner,'fixture')
    assert.throws(()=>call('accept',a),/办公软件/)
    assert.equal(fs.existsSync(path.join(root,a.relative)),false)
    fs.unlinkSync(owner)
  }
  assert.equal(call('accept',a).state,'verified')
})

const numbers='xl/worksheets/sheet1.xml'
function invoice(){
  const parts=unpack(makeOffice({file_path:'quote.xlsx',rows:[['0002',2,3,5,10,62]]}).bytes)
  change(parts,numbers,'<v>5</v>','<f>SUM($B$1:C1)</f><v>5</v>')
  change(parts,numbers,'<v>10</v>','<f>D1*2</f><v>10</v>')
  change(parts,numbers,'<v>62</v>','<f>2+20*3</f><v>62</v>')
  return parts
}
test('a literal input changes only that number and stale downstream caches, with a bounded local estimate',()=>{
  const raw=repack(invoice()),before=sha(raw),doc=inspectOffice(raw,'xlsx')
  assert.equal(doc.items[0].edit,undefined)
  assert.equal(doc.items[1].edit,'number')
  const plan=preview(doc,'cell/B1',{text:'10'})
  assert.deepEqual(plan.diff.related,['D1','E1'])
  assert.deepEqual(plan.estimates,[{name:'D1',before:5,after:13},{name:'E1',before:10,after:26}])
  assert.equal(plan.changes.length,3)
  const rendered=renderOffice(doc,plan)
  assert.equal(sha(raw),before)
  assert.equal(rendered.verified.unchanged,rendered.verified.parts-1)
  const copy=inspectOffice(rendered.bytes,'xlsx')
  assert.deepEqual(copy.items.map(r=>r.text),['0002','10','3','=SUM($B$1:C1)','=D1*2','=2+20*3'])
  assert.deepEqual(copy.items.slice(3).map(r=>r.cached),['','','62'])
  assert.equal(copy.items[1].edit,'number')
  for(const value of ['','2','2.0','01',' 4','5.','-0','-0.00','1e7','=C1+1','4%','12,00','2026/01/02','1.5元','0x10','1\n','<v>0</v>','1234567890123456',false,null,3])
    assert.throws(()=>preview(doc,'cell/B1',{text:value}),'must reject '+String(value))
  const next=preview(doc,'cell/B1',{text:'-0.25'})
  assert.equal(next.estimates[1].after,5.5)
  assert.throws(()=>previewOffice(doc,{source:doc.view.source,page:1,key:'cell/B1',edit:'formula',text:'=C1+1'}))
})
test('estimates use arithmetic precedence without formula execution and never read stale or unavailable values',()=>{
  const doc=inspectOffice(repack(invoice()),'xlsx')
  assert.deepEqual(preview(doc,'cell/D1',{text:'=B1+C1*2'}).estimates,
    [{name:'D1',before:5,after:8},{name:'E1',before:10,after:16}])
  assert.equal(preview(doc,'cell/F1',{text:'=-(1+5)/2'}).estimates[0].after,-3)
  for(const text of ['=1/0','=B1+A1','=Y7+1','=SUM(A5:XFD900000)']){
    const plan=preview(doc,'cell/D1',{text})
    assert.deepEqual(plan.estimates.map(s=>s.after),[null,null])
    assert.deepEqual(plan.estimates.map(s=>s.before),[5,10])
  }
  const original=invoice()
  change(original,numbers,'<v>5</v>','<v>77</v>')
  assert.equal(preview(inspectOffice(repack(original),'xlsx'),'cell/B1',{text:'10'}).estimates[0].before,5)
})
test('noncanonical numbers and inherited or ambiguous styles stay read-only',()=>{
  for(const c of ['<c r="B1" s="1" t="n"><v>2</v></c>','<c r="B1" t="n"><v>002</v></c>',
    '<c r="B1" t="b"><v>1</v></c>','<c r="B1" t="n" cm="1"><v>2</v></c>',
    '<c r="B1" t="n"><v>2</v><v>3</v></c>']){
    const p=invoice();change(p,numbers,'<c r="B1" t="n"><v>2</v></c>',c)
    const doc=inspectOffice(repack(p),'xlsx')
    assert.equal(doc.items[1].edit,undefined)
    assert.equal(preview(doc,'cell/C1',{text:'10'}).estimates[0].before,null)
  }
  const p=invoice();change(p,numbers,'<row r="1">','<row r="1" s="1" customFormat="1">')
  assert.equal(inspectOffice(repack(p),'xlsx').items[1].edit,undefined)
})

test('a proposed output is never selected as the presentation, even if such a file exists',async t=>{
  const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'tc-slide-source-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const prompt=request.replace('海岸样稿.pptx','《海岸样稿》这份 PowerPoint')
  const ctx={project:root,prompt}
  const wrong='另存成校样.pptx'
  const original=repack(sample())
  for(const name of [wrong,'校样.pptx'])fs.writeFileSync(path.join(root,name),original)
  const turn={id:'t',prompt,status:'done',intentDraft:true}
  const desk=new ReviewDesk({history:new Map([['chat',{project:root}]]),dir:()=>root,get:()=>({project:root,turns:[turn]})})
  assert.throws(()=>desk.local({root,thread:'chat'},{action:'fromTurn',turn:'t'}))
  for(const dest of ['请另存成校样.pptx','另存为「校样.pptx」','另存副本 “校样.pptx”','请保存为 校样.pptx','帮我导出成校样.pptx',
    '输出文件为《校样.pptx》','写入新的校样.pptx','请新建校样.pptx','Save as "test.pptx"']){
    const input=prompt.replace('请另存成校样.pptx',dest)
    assert.equal(slideRequest({...ctx,prompt:input}),null,input)
    const events=[]
    await runAgent({...ctx,prompt:input,controller:new AbortController(),emit:e=>events.push(e),request:()=>assert.fail('unexpected request')})
    assert.deepEqual(events.map(e=>e.type),['session','intentDraft','text'])
    assert.equal(events[1].needsSource,true)
    assert.match(events.at(-1).delta,/原稿.*\.pptx.*没有.*写入/)
  }
  assert.deepEqual(fs.readdirSync(root).filter(n=>n.endsWith('.pptx')).sort(),[wrong,'校样.pptx'].sort())
  assert.ok(fs.readFileSync(path.join(root,wrong)).equals(original))
})
test('file selection preserves quoted basenames and excludes filenames from page and motion parsing',()=>{
  const parse=name=>slideRequest({project:'demo',prompt:request.replace('海岸样稿.pptx',name)})
  for(const name of ['打开样稿.PPTX','处理方案 2.pptx','请保留-标题.pptx','年度.v2.PPTX','第3页 ID8.pptx','另存成校样.pptx'])
    assert.deepEqual(parse('《'+name+'》'),{name,page:2,rank:1,id:'7',instruction:'右移5毫米'})
  for(const name of ['中国蓝.pptx','下雨天.pptx','里面.pptx','的确.pptx'])
    assert.equal(parse(name)?.name,name)
  for(const name of ['海岸 样稿.pptx','《海岸 样稿.pptx','《一.pptx》和《二.pptx》','先另存为副本.pptx'])
    assert.equal(parse(name),null,name)
  const ctx={project:'demo',prompt:'请把海岸样稿.pptx第2页第一张图片右移5mm，另存为《第5页 - 校样.pptx》'}
  assert.equal(slideRequest(ctx)?.name,'海岸样稿.pptx')
  assert.equal(slideRequest({...ctx,prompt:'另存为副本.pptx，'+ctx.prompt.split('，')[0]}),null)
  assert.equal(slideRequest({...ctx,prompt:'请不要右移5mm。海岸样稿.pptx第2页第一张图片'}),null)
})


for(const [kind,part,before,after] of [
  ['theme','ppt/theme/theme1.xml','C83932','5788AB'],
  ['master','ppt/slideMasters/slideMaster1.xml','<p:cSld>','<p:cSld name="Edited">'],
  ['layout','ppt/slideLayouts/slideLayout1.xml','name="Blank"','name="New layout"'],
  ['different object position',p2,'x="5500000"','x="6300000"'],
  ['picture layer',p2,'id="8" name="card"','id="8" name="chart"'],
  ['title style',p2,'sz="4000"','sz="5600"']
]){
  test('a changed '+kind+' must not reuse the proposed move even when its picture still matches',t=>{
    const {root,call,parts,save,a}=moveReview(t)
    change(parts,part,before,after)
    save()
    const next=call('open')
    assert.equal(next.review.stale,true)
    assert.equal(next.review.canRenew,false)
    assert.throws(()=>call('renew',renew(next)))
    assert.throws(()=>call('accept',a))
    assert.equal(fs.existsSync(path.join(root,a.relative)),false)
  })
}


test('desktop takeover survives restart, retains the comparison and does not restore old approvals',t=>{
  const {file,root,call,parts,save,a}=moveReview(t)
  assert.equal(a.canHold,true)
  const held=call('hold',a)
  assert.equal(held.review.state,'held')
  assert.equal(held.review.stale,false)
  assert.equal(held.review.canRenew,true)
  for(const action of ['accept','share','preview','undo','hold'])assert.throws(()=>call(action,held.review))
  const original=fs.readFileSync(file)
  const reopen=(action,attrs={})=>new ReviewDesk({base:root}).local({root},{name:path.basename(file),action,...attrs})
  const first=reopen('open')
  assert.equal(first.view.page,2)
  assert.equal(first.review.state,'held')
  fs.writeFileSync(path.join(root,'~$展示.pptx'),'')
  assert.throws(()=>reopen('renew',renew(first)),/正在编辑/)
  fs.unlinkSync(path.join(root,'~$展示.pptx'))
  assert.deepEqual(original,fs.readFileSync(file))
  change(parts,p2,'Board','Private replacement title')
  save()
  assert.throws(()=>reopen('renew',renew(first)))
  const revised=reopen('open')
  assert.equal(revised.review.stale,true)
  assert.deepEqual(revised.review.comparison,{reason:'ready',before:1440000,current:1440000,after:1620000,field:'x',edited:1})
  assert.doesNotMatch(JSON.stringify(revised.review),/Board|Private replacement/)
  const plan=reopen('renew',renew(revised))
  assert.equal(plan.state,'preview')
  assert.equal(plan.until,0)
  assert.equal(plan.previous,0)
  assert.notEqual(plan.revision,a.revision)
  for(const old of [a,held.review,revised.review])assert.throws(()=>reopen('accept',old))
  assert.equal(fs.existsSync(path.join(root,plan.relative)),false)
  const current=fs.readFileSync(file)
  const result=reopen('accept',plan)
  assert.equal(result.state,'verified')
  const copy=unpack(fs.readFileSync(path.join(root,plan.relative)))
  assert.equal(copy[p2].toString(),parts[p2].toString().replace('x="1440000"','x="1620000"'))
  assert.deepEqual(current,fs.readFileSync(file))
  assert.throws(()=>reopen('accept',plan))
})
test('the same layout does not restore permission or accept an old desktop decision',t=>{
  const {root,call,a}=moveReview(t)
  const held=call('hold',a)
  const resumed=call('renew',renew(held))
  assert.equal(resumed.version,a.version)
  assert.ok(resumed.revision>held.review.revision)
  assert.throws(()=>call('accept',a))
  assert.equal(fs.existsSync(path.join(root,a.relative)),false)
  const again=call('hold',resumed)
  assert.equal(call('cancel',again.review).state,'cancelled')
  assert.throws(()=>call('renew',renew(again)))
})
test('do not move another file with the same name, even if its bytes match',t=>{
  const {root,file,call,a}=moveReview(t)
  const origin=path.join(root,'old.pptx')
  fs.renameSync(file,origin)
  fs.copyFileSync(origin,file)
  const replaced=call('open')
  assert.equal(replaced.review.comparison.reason,'replaced')
  assert.equal(replaced.review.canRenew,false)
  assert.throws(()=>call('renew',renew(replaced)))
  assert.throws(()=>call('accept',a))
})
test('a manual position change gets its own current value and never a silent second move',t=>{
  const {call,parts,save,a}=moveReview(t)
  call('hold',a)
  change(parts,p2,'x="1440000"','x="1620000"')
  save()
  const row=call('open')
  assert.deepEqual(row.review.comparison,{reason:'picture',field:'x',before:1440000,current:1620000,after:1620000})
  assert.equal(row.review.canRenew,false)
  assert.throws(()=>call('renew',renew(row)))
  assert.equal(call('cancel',row.review).state,'cancelled')
})


test('a missing or unreadable draft after manual takeover can be retired without touching another file',t=>{
  const {call,file,root,a}=moveReview(t)
  call('hold',a)
  const backup=path.join(root,'kept.pptx')
  fs.renameSync(file,backup)
  const old=fs.readFileSync(backup)
  for(const missing of [true,false]){
    if(!missing)fs.writeFileSync(file,'still saving')
    const opened=call('open')
    assert.equal(opened.unavailable,true)
    assert.equal(opened.review.state,'held')
    assert.equal(opened.view,undefined)
    assert.equal(opened.review.canRenew,undefined)
    assert.throws(()=>call('accept',a))
    assert.throws(()=>call('share',opened.review))
    if(!missing)assert.equal(call('cancel',opened.review).state,'cancelled')
  }
  assert.equal(fs.readFileSync(file,'utf8'),'still saving')
  assert.deepEqual(old,fs.readFileSync(backup))
  assert.equal(fs.existsSync(path.join(root,a.relative)),false)
})


test('a held horizontal plan can bring back only X after a local Y change and title edit',t=>{
  const {root,file,call,parts,save,a}=moveReview(t)
  const initial=fs.readFileSync(file)
  const held=call('hold',a)
  change(parts,p2,'y="4000000"','y="4212000"')
  change(parts,p2,'Board','Edited local title')
  save()
  const current=fs.readFileSync(file)
  assert.notDeepEqual(current,initial)
  const open=(action,attrs={})=>new ReviewDesk({base:root}).local({root},{name:path.basename(file),action,...attrs})
  const modified=open('open')
  assert.equal(modified.review.canRenew,true)
  assert.deepEqual(modified.review.comparison,{
    reason:'ready',field:'x',before:1440000,current:1440000,after:1620000,edited:1,
    keep:{field:'y',before:4000000,current:4212000}
  })
  assert.throws(()=>open('renew',renew(held)))
  assert.throws(()=>open('accept',a))
  const fresh=open('renew',renew(modified))
  assert.equal(fresh.state,'preview')
  assert.equal(fresh.until,0)
  assert.notEqual(fresh.version,a.version)
  assert.equal(fs.existsSync(path.join(root,fresh.relative)),false)
  assert.equal(fresh.trail.at(-1).op,'renew')
  assert.equal(fresh.trail.at(-1).fromVersion,a.version)
  assert.throws(()=>open('renew',renew(modified)))
  assert.throws(()=>open('accept',held.review))
  const copy=open('accept',fresh)
  assert.equal(copy.state,'verified')
  assert.throws(()=>open('accept',fresh))
  const output=unpack(fs.readFileSync(path.join(root,copy.relative)))
  for(const [part,bytes] of Object.entries(parts)){
    const expected=part===p2?Buffer.from(bytes.toString().replace('x="1440000"','x="1620000"')):Buffer.from(bytes)
    assert.deepEqual(Buffer.from(output[part]),expected,part)
  }
  assert.deepEqual(current,fs.readFileSync(file))
})
test('a held vertical plan keeps an independent X, then refuses changes after the new preview',t=>{
  const {call,parts,save,draft,a}=moveReview(t)
  const p=call('preview',{...a,draft:{...draft,instruction:'下移2毫米'}})
  call('hold',p)
  change(parts,p2,'x="1440000"','x="1260000"')
  save()
  const revised=call('open')
  assert.deepEqual(revised.review.comparison.keep,{field:'x',before:1440000,current:1260000})
  const fresh=call('renew',renew(revised))
  change(parts,p2,'y="4000000"','y="4100000"')
  save()
  assert.throws(()=>call('accept',fresh))
  assert.equal(call('open').review.canRenew,false)
})
for(const changeKind of ['not paused','other picture','on same axis','same name, new id','different asset','another slide','other layer']){
  test('an independent coordinate does not hide a conflict: '+changeKind,t=>{
    const {root,call,parts,save,a}=moveReview(t)
    if(changeKind!=='not paused')call('hold',a)
    change(parts,p2,'y="4000000"','y="4212000"')
    if(changeKind==='other picture')change(parts,p2,'x="5500000"','x="5600000"')
    if(changeKind==='on same axis')change(parts,p2,'x="1440000"','x="1512000"')
    if(changeKind==='same name, new id')change(parts,p2,'id="7"','id="17"')
    if(changeKind==='different asset')parts['ppt/media/rect.png']=Buffer.of(45,17,9)
    if(changeKind==='another slide')change(parts,'ppt/slides/slide1.xml','>A<','>Changed<')
    if(changeKind==='other layer')change(parts,p2,'name="card"','name="layer"')
    save()
    const modified=call('open')
    assert.equal(modified.review.canRenew,false)
    assert.throws(()=>call('renew',renew(modified)))
    assert.throws(()=>call('accept',a))
    assert.equal(fs.existsSync(path.join(root,a.relative)),false)
  })
}
