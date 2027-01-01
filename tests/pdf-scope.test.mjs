import test from 'node:test'
import assert from 'node:assert/strict'
import {finishFixture} from './fixture-finished.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {checkMedia,scopePdfs,pdfInfo,pdfPreview,parsePdfScope,attachmentBlocks} from '../src/attachments.mjs'
import {execute} from '../src/actions.mjs'
import {runAgent} from '../src/framework.mjs'
import {Store} from '../src/store.mjs'
import {updateNotes,effectiveNotes} from '../src/rolling-memory.mjs'
const bytes='%PDF-1.4\nsynthetic\n'
const hash=s=>createHash('sha256').update(s).digest('hex')
const doc={name:'example.pdf',text:'[PDF 1 / 3]\nORCHARD-9841\n[PDF 2 / 3]\nCYPRESS-3612\n[PDF 3 / 3]\nACACIA-9172',pdfHash:hash(bytes)}
const redacted=/ORCHARD|ACACIA/
const selected=()=>scopePdfs([{...doc,pdfScope:'2'}])[0]
function base(t){
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'tc-scope-')))
  const root=path.join(dir,'work'),loose=path.join(dir,'loose')
  fs.mkdirSync(root);fs.mkdirSync(loose)
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return {root,open:()=>new Store(path.join(dir,'data'),loose)}
}
test('an attachment needs a file-bound explicit selection, even if a prompt mentions pages or the whole document',async()=>{
  assert.equal(parsePdfScope('3, 2, 2，1'),'1-3')
  for(const pdfScope of [undefined,'',0,'0','-2','3-1','1,,,2','301','4','undefined','1,all']){
    assert.throws(()=>scopePdfs([{...doc,pdfScope}]))
  }
  for(const text of ['no markers','[PDF 2 / 3]\n','[PDF 2 / 3]\nwrong\n[PDF 2 / 3]\nsecond','[PDF 1 / 3]\nfoo\n[PDF 2 / 4]\nbar','[PDF 1 / 3]\nfirst\n[PDF 3 / 3]\nthrid']){
    assert.throws(()=>scopePdfs([{...doc,pdfScope:'2',text}]))
  }
  const one=selected()
  assert.throws(()=>scopePdfs([{...one,pdfScope:'all'}]))
  assert.equal(pdfInfo(one).complete,false)
  assert.throws(()=>scopePdfs([one,{...one,name:'other.pdf'}]))
  assert.throws(()=>scopePdfs([one,{...one,pdfHash:hash('different'),name:'EXAMPLE.PDF'}]))
  assert.equal(scopePdfs([{...doc,pdfScope:'all'}])[0].text,doc.text)
  for(const prompt of ['总结全文','Read page 1','Read only page 2','只读第2页，第2页','排除第1、3页']){
    let calls=0
    await assert.rejects(runAgent({mediaInput:[doc],prompt,controller:new AbortController(),request:()=>calls++}),/选择页码/)
    assert.equal(calls,0)
    const input=attachmentBlocks([one],prompt)[0].text
    assert.match(input,/CYPRESS/)
    assert.doesNotMatch(input,redacted)
  }
})
test('two PDFs keep independent non-adjacent page sets and escaped filename-safe instructions',()=>{
  const other={...doc,name:'other.PDF',pdfHash:hash('second'),pdfScope:'1,3',text:doc.text.replace('CYPRESS','BLOCKED')}
  const [a,b]=scopePdfs(checkMedia([{...doc,pdfScope:'2'},other]))
  const view=attachmentBlocks([a,b],'只看第 1 页')
  assert.doesNotMatch(view[0].text,redacted)
  assert.match(view[1].text,/ORCHARD[\s\S]*ACACIA/)
  assert.doesNotMatch(view[1].text,/BLOCKED/)
  assert.throws(()=>pdfPreview(b,'读取第二页',2),/仅核对/)
  assert.match(pdfPreview(b,'查看',3),/ACACIA/)
})
test('disk Read cannot widen a selected preview, including renamed identical files and worker access',async t=>{
  const {root}=base(t)
  const context={project:root,mediaInput:[selected()],prompt:'读取',mode:'read',signal:new AbortController().signal,announce(){},
    readPdf:()=>assert.fail('should not reopen bound PDF')}
  const read=(file_path,page,worker)=>execute({...context,worker},{name:'Read',input:{file_path,page}})
  for(const name of [doc.name,'alias.pdf']){
    fs.writeFileSync(path.join(root,name),bytes)
    assert.match(await read(name),/CYPRESS/)
    assert.doesNotMatch(await read(name,2),redacted)
    await assert.rejects(read(name,3),/仅核对/)
    await assert.rejects(read(name,undefined,{}),/主任务/)
  }
  await assert.rejects(read('attachment:'+doc.name,1),/仅核对/)
  fs.writeFileSync(path.join(root,doc.name),bytes+'changed')
  await assert.rejects(read(doc.name),/一致/)
  assert.doesNotMatch(await read('attachment:'+doc.name),redacted)
})
test('real tool loop returns a denial to the model and can reread the selected page',async t=>{
  const {root}=base(t)
  const frames=[],events=[]
  await runAgent({project:root,provider:'openai',model:'gpt-6.2-astra',effort:'high',mode:'read',
    key:'sk-'+'Q'.repeat(40),controller:new AbortController(),prompt:'核对附件。',mediaInput:[selected()],
    emit:e=>events.push(e),request:async(_,opts)=>{
      frames.push(opts.body)
      const i=frames.length
      const output=i<=2?[{type:'function_call',name:'Read',call_id:'fixture'+i,
        arguments:JSON.stringify({file_path:'attachment:'+doc.name,page:i===1?3:2})}]:
        [{type:'message',role:'assistant',content:[{type:'output_text',text:'已核对。'}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
    }})
  assert.equal(frames.length,3)
  assert.match(frames[1],/仅核对 PDF 第 2 页/)
  assert.equal(frames[2].split('CYPRESS-3612').length,3)
  assert.doesNotMatch(JSON.stringify([frames,events]),redacted)
})
test('Store retains only selected pages across restart, edit, handoff and notes, rejecting preview tampering',async t=>{
  const {root,open}=base(t)
  let store=open()
  store.project(root)
  store.select('local','qwen3.5:4b',{url:'http://127.0.0.1:11434',kind:'ollama',model:'qwen3.5:4b',context:8192})
  const chat=store.begin('说明第 2 页',[],{localService:store.prefs.localService,mediaInput:[{...doc,pdfScope:'2'}]})
  const turn=chat.turns.at(-1),[item]=turn.media
  assert.equal(item.pdfScope,'2')
  assert.doesNotMatch(fs.readFileSync(store.mediaFile(chat.id,item),'utf8'),redacted)
  turn.status='error';store.save(chat)
  store=open()
  const input=store.retryInput(chat.id,turn.id,'修改提示，不再写页码')
  assert.equal(input.media[0].pdfScope,'2')
  assert.doesNotMatch(JSON.stringify(input.media),redacted)
  const noteTurn={...turn,execution:structuredClone(turn.execution),items:[{kind:'text',content:input.media[0].text}]}
  finishFixture(noteTurn)
  updateNotes(chat,noteTurn,store.prefs)
  assert(chat.notes?.length)
  assert.doesNotMatch(JSON.stringify(effectiveNotes(store,chat)),redacted)
  let body
  await runAgent({project:root,provider:'openai',model:'gpt-6.2-astra',effort:'high',mode:'read',
    key:'sk-'+'Q'.repeat(40),controller:new AbortController(),prompt:input.prompt,mediaInput:input.media,
    turns:[{...noteTurn,model:'old-model'},{prompt:input.prompt,items:[]}],emit(){},
    request:async(_,opts)=>{
      body=opts.body
      const output=[{type:'message',role:'assistant',content:[{type:'output_text',text:'ok'}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
    }})
  assert.match(body,/CYPRESS/)
  assert.doesNotMatch(body,redacted)
  fs.appendFileSync(store.mediaFile(chat.id,item),'\nchanged')
  assert.throws(()=>store.retryInput(chat.id,turn.id),/已改变/)
})
