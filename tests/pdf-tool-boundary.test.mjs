import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {execute} from '../src/actions.mjs'
import {runAgent} from '../src/framework.mjs'
import {scopePdfs} from '../src/attachments.mjs'
import {Store} from '../src/store.mjs'

const bytes='%PDF-1.4\nstream\n(FIRST-1441) Tj\n(MIDDLE-2442) Tj\n(LAST-3443) Tj\nendstream\n%%EOF'
const doc={name:'三页.pdf',text:'[PDF 1 / 3]\nFIRST-1441\n[PDF 2 / 3]\nMIDDLE-2442\n[PDF 3 / 3]\nLAST-3443',
  pdfHash:createHash('sha256').update(bytes).digest('hex'),pdfScope:'2'}
const adjacent=/FIRST-1441|LAST-3443/
function fixture(t){
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'tc-pdf-tools-')))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const project=path.join(root,'项目 空格'),loose=path.join(root,'loose')
  fs.mkdirSync(project);fs.mkdirSync(loose)
  const open=()=>new Store(path.join(root,'data'),loose)
  const store=open()
  store.project(project)
  store.select('local','qwen3.5:4b',{url:'http://127.0.0.1:11434',kind:'ollama',model:'qwen3.5:4b',context:8192})
  const chat=store.begin('按范围检查资料',[],{localService:store.prefs.localService,mediaInput:[doc]})
  chat.turns[0].status='done'
  store.save(chat)
  for(const name of [doc.name,'不同名.PDF','看似文本.txt','别名'])fs.writeFileSync(path.join(project,name),bytes)
  const reopened=open(),turns=reopened.get(chat.id).turns.concat({prompt:'继续',items:[]})
  const ctx={project,mode:'read',prompt:'继续',turns,signal:new AbortController().signal,announce(){},
    readPdf:()=>assert.fail('must not reopen the PDF as an unrestricted document'),
    priorPdf:(turn,item)=>reopened.mediaPreview(chat.id,turn,item)}
  const call=(name,input,patch)=>execute({...ctx,...patch},{name,input})
  const read=(file_path,page,patch)=>call('Read',{file_path,page},patch)
  return {root,project,ctx,read,call,chat,store}
}

test('handoff retains the deny boundary for both a renamed PDF and changed same-name original',async t=>{
  const {project,store,read}=fixture(t)
  const dest=store.handoff('openai','gpt-6.2-astra')
  const patch={turns:dest.turns,pdfExclusions:dest.pdfExclusions}
  await assert.rejects(read('不同名.PDF',1,patch),/原附件/)
  fs.writeFileSync(path.join(project,doc.name),bytes+'changed')
  await assert.rejects(read(doc.name,3,patch),/原附件/)
})

test('Grep and plain-text tools skip raw PDF streams, including copies without a PDF extension',async t=>{
  const {project,read,call}=fixture(t)
  fs.writeFileSync(path.join(project,'普通.txt'),'normal FIRST-9999')
  const mediaInput=scopePdfs([doc])
  for(const patch of [{mediaInput},{},{worker:{}},{companion:true},{timer:true},{turns:[]}]){
    const result=await call('Grep',{pattern:'FIRST-'},patch)
    assert.match(result,/normal FIRST-9999/)
    assert.match(result,/已跳过 PDF/)
    assert.doesNotMatch(result,adjacent)
    for(const file of ['看似文本.txt','别名'])await assert.rejects(read(file,undefined,patch),/PDF/)
  }
  for(const name of ['Edit','Write']){
    await assert.rejects(call(name,{file_path:'看似文本.txt',old_string:'FIRST',new_string:'other',content:'other'},
      {mode:'review',confirm:()=>assert.fail('raw PDF must not enter approval patches')}),/PDF/)
  }
  assert.equal(fs.readFileSync(path.join(project,'看似文本.txt'),'utf8'),bytes)
  assert.match(await call('Glob',{pattern:'*.pdf'}),/三页\.pdf/)
})

test('Queued and resumed disk reads need an authorized file, exact bytes, and the saved page selection',async t=>{
  const {read,project,chat,store}=fixture(t)
  for(const file of [doc.name,'不同名.PDF']){
    assert.match(await read(file),/MIDDLE-2442/)
    assert.doesNotMatch(await read(file,2),adjacent)
    for(const page of [1,3])await assert.rejects(read(file,page),/仅核对 PDF 第 2 页/)
    for(const patch of [{worker:{}},{timer:true}])await assert.rejects(read(file,2,patch),/主任务/)
    await assert.rejects(read(file,2,{priorPdf:undefined}),/无法核对/)
  }
  await assert.rejects(read('attachment:'+doc.name,2),/找不到本轮/)
  fs.writeFileSync(path.join(project,doc.name),bytes+'changed')
  await assert.rejects(read(doc.name),/不一致/)
  fs.appendFileSync(store.mediaFile(chat.id,chat.turns[0].media[0]),'\nFIRST-1441')
  await assert.rejects(read('不同名.PDF'),/已改变/)
})

test('A conflicting history cannot silently union scopes or substitute a name for path approval',async t=>{
  const {ctx,read,root}=fixture(t)
  const unsafe=[...ctx.turns,{media:[{...doc,pdfScope:'all'}]}]
  await assert.rejects(read(doc.name,undefined,{turns:unsafe}),/冲突/)
  await assert.rejects(read(doc.name,2,{turns:[{...ctx.turns[0],originProject:'old'}]}),/冲突/)
  const outside=path.join(root,doc.name)
  fs.writeFileSync(outside,bytes)
  await assert.rejects(read(outside,2,{confirm:async()=>false}),/拒绝/)
  await assert.rejects(read(outside,1,{confirm:async()=>true}),/仅核对/)
  assert.match(await read(outside,2,{confirm:async()=>true}),/MIDDLE-2442/)
  assert.match(await read(doc.name,3,{turns:unsafe,mediaInput:scopePdfs([{...doc,pdfScope:'all'}])}),/LAST-3443/)
  fs.writeFileSync(path.join(ctx.project,'independent.pdf'),bytes+'other')
  assert.match(await read('independent.pdf',3,{readPdf:()=>doc.text}),/LAST-3443/)
})

test('Same names in different turns use their own digest, without borrowing broader grants or blocking a new selection',async t=>{
  const {ctx,project,read,store,chat}=fixture(t)
  const otherBytes=bytes+'second'
  const other={...doc,pdfHash:createHash('sha256').update(otherBytes).digest('hex'),pdfScope:'all',
    text:doc.text.replace('MIDDLE-2442','SECOND-0002')}
  const next=store.begin('另一个文件',[],{localService:store.prefs.localService,mediaInput:[other]})
  assert.equal(next.id,chat.id)
  const patch={turns:next.turns,priorPdf:(turn,item)=>store.mediaPreview(chat.id,turn,item)}
  assert.match(await read(doc.name,2,patch),/MIDDLE-2442/)
  await assert.rejects(read(doc.name,3,patch),/仅核对/)
  await assert.rejects(read('不同名.PDF',3,patch),/仅核对/)
  fs.writeFileSync(path.join(project,doc.name),otherBytes)
  assert.match(await read(doc.name,2,patch),/SECOND-0002/)
  const changed={...other,name:'另一份.pdf'}
  await assert.rejects(read(doc.name,1,{...ctx,turns:ctx.turns.concat({media:[changed]})}),/不一致/)
})

test('Model handoff includes the scope, no automatic resend and no renamed PDF masquerading as project rules',async t=>{
  const {project,ctx}=fixture(t)
  fs.writeFileSync(path.join(project,'AGENTS.md'),bytes)
  fs.writeFileSync(path.join(project,'CLAUDE.md'),'SYNTHETIC_PROJECT_RULE')
  let body
  await runAgent({...ctx,provider:'openai',model:'gpt-6.2-astra',effort:'high',controller:new AbortController(),emit(){},
    key:'sk-'+'Q'.repeat(40),request:async(_,opts)=>{
      body=opts.body
      const output=[{type:'message',role:'assistant',content:[{type:'output_text',text:'ok'}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
    }})
  assert.match(body,/第 2 页/)
  assert.match(body,/SYNTHETIC_PROJECT_RULE/)
  assert.doesNotMatch(body,/FIRST-1441|MIDDLE-2442|LAST-3443/)
})
