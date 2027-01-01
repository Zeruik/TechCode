import test from 'node:test'
import assert from 'node:assert/strict'
import {checkMedia,maxLetters,attachmentBlocks} from '../src/attachments.mjs'
import {estimate,limitLoop,historyFor} from '../src/context.mjs'
import {renderMarkdown as md} from '../src/markdown.mjs'
import {Store} from '../src/store.mjs'
import {finishFixture} from './fixture-finished.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('attachment snapshots reject sensitive paths, secret patterns, oversized or ambiguous inputs',()=>{
  const m={name:'x.txt',text:'hello'}
  for(const name of ['.env','vault.json','../a.txt','C:\\a.txt','x\u202Etxt'])assert.throws(()=>checkMedia([{...m,name}]))
  for(const text of ['sk-'+'x'.repeat(40),'ghp_'+'a'.repeat(30),'abc\0','x'.repeat(maxLetters+1)])assert.throws(()=>checkMedia([{...m,text}]))
  assert.throws(()=>checkMedia([m],16))
  assert.throws(()=>checkMedia([{...m,image:'not an image'}]))
  assert.deepEqual(checkMedia([{...m,privatePath:'x'}]),[m])
})
test('private snapshots survive branch without being replayed in history',()=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-attachments-'))
  try{
    const project=path.join(base,'project')
    fs.mkdirSync(project)
    const store=new Store(path.join(base,'data'),project)
    store.change({provider:'openai',models:{openai:'gpt-4o'}})
    const mediaInput=[{name:'demo.docx',text:'private marker'}],chat=store.begin('test',[],{mediaInput})
    const t=chat.turns[0]
    finishFixture(t);store.save(chat)
    const get=id=>store.mediaPreview(id,t.id,t.media[0].id)
    assert.deepEqual(get(chat.id),mediaInput[0])
    assert(!JSON.stringify(t).includes('private marker'))
    const history=JSON.stringify(historyFor([t,{}],{size:64000},0))
    assert(!history.includes('private marker'))
    assert(history.includes('demo.docx'))
    store.branch(chat.id,t.id)
    assert.notEqual(store.prefs.chat,chat.id)
    assert.deepEqual(get(store.prefs.chat),mediaInput[0])
    assert.throws(()=>store.mediaPreview(chat.id,'missing',t.media[0].id))
    assert.throws(()=>store.mediaFile(chat.id,{id:'../escape'}))
  }finally{fs.rmSync(base,{recursive:true,force:true})}
})
test('image accounting and compaction keep the user image, latest frame and tool IDs',()=>{
  const blocks=()=>attachmentBlocks([{name:'image.png',image:'x'.repeat(1e6)}])
  const user=blocks(),results=Array.from({length:6},(_,i)=>({type:'tool_result',tool_use_id:'id'+i,content:blocks()}))
  assert(estimate(user)>2000&&estimate(user)<3000)
  const messages=[{role:'user',content:user},{role:'user',content:results}],limit={size:8200}
  assert.throws(()=>limitLoop(messages,limit,0,false))
  const count=limitLoop(messages,limit,0,true)
  assert(count.reduced>=4&&count.used<count.before)
  assert.equal(user[1].type,'image')
  assert.equal(results.at(-1).content[1].type,'image')
  assert.equal(results[0].tool_use_id,'id0')
  assert(!('source' in results[0].content[1]))
})
test('math, foldable code and project links do not activate HTML or external resources',()=>{
  const ticks=String.fromCharCode(96).repeat(3)
  const html=md(['Round $x^2$ and \\(x+1\\)','$$','\\frac{1}{2}','$$','\\[x\\]',ticks+'js','const a = 1',ticks,
    '[view](doc.docx) [bad](https://example.org/a.pdf) ![logo](https://example.org/evil)', '<script>x</script>',
    '$\\href{javascript:evil}{Y}$','$\\includegraphics{https://example.org/image}$'].join('\n'))
  assert.equal((html.match(/<math /g)||[]).length,4)
  assert.equal((html.match(/data-copy=/g)||[]).length,3)
  assert.equal((html.match(/class="docRef"/g)||[]).length,1)
  assert(!/<script|<img|<a |href=/i.test(html))
  assert(!md('Costs $12 or $20').includes('<math'))
})

test('opaque local attachments survive reopen and branch without leaking bytes to model input',()=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'attachments-project-'))
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'attachments-store-'))
  try{
    const store=new Store(data,project)
    store.select('local','test-model')
    const raw=Buffer.from([80,75,3,4,255,0,128,37]).toString('base64')
    const item={name:'测试.epro',raw}
    assert(!JSON.stringify(attachmentBlocks([item])).includes(raw))
    const chat=store.begin('存档',[],{mediaInput:[item,item]})
    const turn=chat.turns[0]
    finishFixture(turn);store.save(chat)
    assert.notEqual(turn.media[0].id,turn.media[1].id)
    const again=new Store(data,project)
    assert.deepEqual(again.mediaPreview(chat.id,turn.id,turn.media[0].id),item)
    again.branch(chat.id,turn.id)
    assert.deepEqual(again.mediaPreview(again.prefs.chat,turn.id,turn.media[1].id),item)
    fs.writeFileSync(again.mediaFile(chat.id,turn.media[0]),Buffer.alloc(8))
    assert.throws(()=>again.mediaPreview(chat.id,turn.id,turn.media[0].id))
    assert.throws(()=>checkMedia([{name:'../x',raw}]))
  }finally{fs.rmSync(data,{recursive:true,force:true});fs.rmSync(project,{recursive:true,force:true})}
})
