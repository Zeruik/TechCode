import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {setImmediate as nextTick} from 'node:timers/promises'
import {runAgent} from '../src/framework.mjs'
import {grantKey} from '../src/grants.mjs'
import {Store} from '../src/store.mjs'
import {authorPlan} from '../src/word-author.mjs'
import {wordParagraphs} from '../src/word-reader.mjs'
import {approvedPatch} from '../src/word-review.mjs'

const key=n=>'第'+n+'段'
const prose=n=>'巡查员根据树冠颜色和叶片形态，核对样方'+n+'中的物种记录。'
const numbers=(start,end)=>Array.from({length:end-start+1},(_,i)=>start+i)
const paragraphs=(start,end)=>numbers(start,end).map(n=>key(n)+'：'+prose(n))
const draft=(title,start,end)=>['# '+title,...paragraphs(start,end),''].join('\n')

// Scripted model and approvals, real draft files and Store. Reopen the store
// before each turn, including the desktop's retryInput -> begin retry path.
async function project(t,respond,last=3,end=8){
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'tc-word-repair-')))
  const dir=path.join(root,'project'),open=()=>new Store(path.join(root,'data'),path.join(root,'loose'))
  fs.mkdirSync(dir)
  const file=name=>path.join(dir,name)
  const blob=file('sha256-'+'0'.repeat(64)),details={format:'gguf'}
  fs.writeFileSync(blob,'GGUF')
  const prompt='/分章写Word 林间样方.docx\n林缘 | 1-'+last+' | 10\n林地 | '+(last+1)+'-'+end+' | 10'
  const model='fixture:local'
  const requests=[],approvals=[]
  const server=http.createServer(async(req,res)=>{
    let data=''
    for await(const chunk of req)data+=chunk
    if(req.url==='/api/tags')return res.end(JSON.stringify({models:[{model,details,size:2000000}]}))
    if(req.url==='/api/show')return res.end(JSON.stringify({details,modelfile:'FROM '+blob,capabilities:['tools','thinking']}))
    if(req.url!=='/api/chat'){res.writeHead(404);return res.end()}
    const keys=JSON.parse(data).format.required
    requests.push(keys)
    const rows=Object.fromEntries(keys.map(k=>[k,prose(Number(k.slice(1,-1)))]))
    respond(rows,requests.length)
    res.end(JSON.stringify({done:true,message:{content:JSON.stringify(rows)},eval_count:50,prompt_eval_count:30})+'\n')
  })
  t.after(()=>{server.close();fs.rmSync(root,{recursive:true,force:true})})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const localService={kind:'ollama',url:'http://127.0.0.1:'+server.address().port,context:8192,model}
  const initial=open()
  initial.project(dir)
  initial.select('local',model,localService)
  initial.change({access:'ask'})
  const state={requests,approvals}
  async function run(approve=()=>true,{retry=false,edited,overrides={}}={}){
    const store=open(),previous=store.get(store.prefs.chat)?.turns.at(-1)
    const retryId=retry===true?previous.id:retry||null
    const input=retryId?store.retryInput(store.prefs.chat,retryId,edited):{prompt,files:[]}
    const chat=store.begin(input.prompt,input.files,{mediaInput:input.media,localService,effort:'none'},null,retryId)
    const turn=chat.turns.at(-1)
    const {specs,output}=authorPlan({prompt,model,chatId:chat.id})
    Object.assign(state,{first:file(specs[0].file),second:file(specs[1].file),output:file(output),turn})
    const items=new Map(),events=[],controller=new AbortController()
    const emit=e=>{
      events.push(e)
      if(e.type==='tool')items.set(e.callId,{kind:'tool',tool:e.tool,id:e.callId,summary:e.summary})
      if(e.type==='toolResult')Object.assign(items.get(e.callId),{done:true,failed:e.failed})
      if(e.type==='automatic')items.get(e.callId).patch=e.patch
    }
    const ask=async q=>{
      approvals.push({id:q.callId,tool:q.tool,grant:grantKey(chat,turn,q)})
      const allowed=await approve(q,controller)
      if(allowed)items.get(q.callId).patch=approvedPatch(q.patch)
      else items.get(q.callId).denied=true
      return allowed
    }
    try{
      await runAgent({...chat,chatId:chat.id,...turn,enableWordSections:true,controller,ask,emit,...overrides})
      turn.status='done'
      return events
    }catch(error){
      turn.status=controller.signal.aborted?'stopped':'error'
      throw error
    }finally{turn.items=[...items.values()];store.save(chat)}
  }
  return Object.assign(state,{run,prompt})
}

function duplicateRows(rows,call){
  if(call!==2)return
  rows[key(4)]=' '+prose(2)+' ' // Cross-chapter, with different labels and whitespace.
  rows[key(6)]=prose(5)         // Keep the first occurrence in this batch.
  rows[key(7)]=prose(2)
}

test('only repeated bodies in a mixed batch are regenerated, in their original slots',async t=>{
  const f=await project(t,(rows,call)=>{
    duplicateRows(rows,call)
    // A full-batch retry would silently change these already valid paragraphs.
    if(call===3)for(const n of [5,8])if(key(n) in rows)rows[key(n)]=prose(n+100)
  })
  await f.run()
  assert.deepEqual(f.requests,[[1,2,3],[4,5,6,7,8],[4,6,7]].map(ns=>ns.map(key)))
  assert.equal(fs.readFileSync(f.first,'utf8'),draft('林缘',1,3))
  assert.equal(fs.readFileSync(f.second,'utf8'),draft('林地',4,8))
  assert.deepEqual(wordParagraphs(f.output),['林缘',...paragraphs(1,3),'林地',...paragraphs(4,8)])
})

for(const [reason,corrupt,expected] of [
  ['a retained row',rows=>{rows[key(6)]=prose(5)},/重复/],
  ['an earlier chapter',rows=>{rows[key(4)]=prose(1)},/重复/],
  ['another replacement',rows=>{rows[key(7)]=prose(4)},/重复/],
  ['an unrequested paragraph',rows=>{rows[key(8)]=prose(108)},/编号/],
  ['an incomplete body',rows=>{rows[key(7)]='太短'},/不足/]
]){
  test('reject a repair containing '+reason+' without a third attempt or a partial draft',async t=>{
    const f=await project(t,(rows,call)=>{
      duplicateRows(rows,call)
      if(call===3)corrupt(rows)
    })
    await assert.rejects(f.run(),expected)
    assert.equal(f.requests.length,3)
    assert.deepEqual(f.requests.at(-1),[4,6,7].map(key))
    assert.deepEqual(f.approvals.map(q=>q.tool),['Write'])
    assert.equal(fs.readFileSync(f.first,'utf8'),draft('林缘',1,3))
    assert(!fs.existsSync(f.second))
    assert(!fs.existsSync(f.output))
  })
}

test('an external edit while a replacement is pending survives both the reply and a resume',async t=>{
  const manual=draft('林缘',1,24).replace(prose(9),'由用户补记现场树种，保留原始手绘分布图。')
  const f=await project(t,(rows,call)=>{
    if(call===2)rows[key(26)]=prose(9)
    if(call===3)fs.writeFileSync(f.first,manual)
  },27,29)
  await assert.rejects(f.run())
  assert.equal(fs.readFileSync(f.first,'utf8'),manual)
  await assert.rejects(f.run(),/草稿与上次核对记录不符/)
  assert.equal(fs.readFileSync(f.first,'utf8'),manual)
  assert.deepEqual(f.requests,[numbers(1,24),[25,26,27],[26]].map(ns=>ns.map(key)))
  assert.deepEqual(f.approvals.map(q=>q.tool),['Write'])
  assert(!fs.existsSync(f.second))
  assert(!fs.existsSync(f.output))
})

test('late approvals after cancellation never write, and resuming needs fresh edit and merge approvals',async t=>{
  const f=await project(t,(rows,call)=>{
    if(call===2||call===4)rows[key(26)]=prose(9)
  },27,29)
  const cancelAt=tool=>async(q,controller)=>{
    if(q.tool===tool){
      controller.abort()
      await nextTick()
    }
    return true
  }
  await assert.rejects(f.run(cancelAt('Edit')))
  assert.deepEqual(f.approvals.map(q=>q.tool),['Write','Edit'])
  assert.equal(fs.readFileSync(f.first,'utf8'),draft('林缘',1,24))
  assert(!fs.existsSync(f.second))
  assert(!fs.existsSync(f.output))

  const retry={retry:true,overrides:{allowFull:()=>true,allowWrite:()=>true,allowAssist:()=>true}}
  await assert.rejects(f.run(cancelAt('CreateOffice'),retry))
  assert.deepEqual(f.approvals.map(q=>q.tool),['Write','Edit','Edit','Write','CreateOffice'])
  assert.equal(f.turn.attempts[0].status,'stopped')
  assert.equal(fs.readFileSync(f.first,'utf8'),draft('林缘',1,27))
  assert.equal(fs.readFileSync(f.second,'utf8'),draft('林地',28,29))
  assert(!fs.existsSync(f.output))

  const events=await f.run(undefined,retry)
  assert.equal(f.turn.attempts.length,2)
  assert(f.approvals[0].grant)
  assert(f.approvals.slice(2).every(q=>q.grant===null))
  assert.deepEqual(f.approvals.map(q=>q.tool),['Write','Edit','Edit','Write','CreateOffice','CreateOffice'])
  assert.equal(new Set(f.approvals.map(q=>q.id)).size,f.approvals.length)
  assert.deepEqual(f.requests,[numbers(1,24),[25,26,27],[26],[25,26,27],[26],[28,29]].map(ns=>ns.map(key)))
  const receipt=events.find(e=>e.type==='toolResult'&&!e.failed&&e.office)
  assert.equal(receipt.office.sha256,createHash('sha256').update(fs.readFileSync(f.output)).digest('hex'))
  assert.deepEqual(wordParagraphs(f.output),['林缘',...paragraphs(1,27),'林地',...paragraphs(28,29)])
})

test('retry recovers earlier writes after a failed repair, and a declined merge still needs approval on fresh submission',async t=>{
  const f=await project(t,(rows,call)=>{
    if(call===2||call===3)rows[key(4)]=prose(2)
  })
  await assert.rejects(f.run(),/尚未保存.*重复/)
  const original=fs.readFileSync(f.first)
  await assert.rejects(f.run(q=>q.tool!=='CreateOffice',{retry:true}),/用户拒绝/)
  assert.deepEqual(fs.readFileSync(f.first),original)
  assert(!fs.existsSync(f.output))
  await f.run()
  assert.deepEqual(f.requests,[[1,2,3],[4,5,6,7,8],[4],[4,5,6,7,8]].map(ns=>ns.map(key)))
  assert.deepEqual(f.approvals.map(q=>q.tool),['Write','Write','CreateOffice','CreateOffice'])
  assert.deepEqual(wordParagraphs(f.output),['林缘',...paragraphs(1,3),'林地',...paragraphs(4,8)])
})

test('retrying an older turn uses the newest complete draft across all later attempts',async t=>{
  const f=await project(t,()=>{},27,29)
  await assert.rejects(f.run(q=>q.tool!=='Edit'),/用户拒绝/)
  const older=f.turn.id
  assert.equal(fs.readFileSync(f.first,'utf8'),draft('林缘',1,24))
  await assert.rejects(f.run(q=>q.tool!=='CreateOffice'),/用户拒绝/)
  await assert.rejects(f.run(q=>q.tool!=='CreateOffice',{retry:true}),/用户拒绝/)
  assert.equal(f.turn.attempts.length,1)
  assert.equal(fs.readFileSync(f.first,'utf8'),draft('林缘',1,27))
  const calls=f.requests.length
  await f.run(undefined,{retry:older})
  assert.equal(f.requests.length,calls)
  assert.deepEqual(f.approvals.map(q=>q.tool),['Write','Edit','Edit','Write','CreateOffice','CreateOffice','CreateOffice'])
  assert.deepEqual(wordParagraphs(f.output),['林缘',...paragraphs(1,27),'林地',...paragraphs(28,29)])
})

for(const change of ['rolled back','removed']){
  test('a '+change+' chapter cannot be silently regenerated from an older matching receipt',async t=>{
    const f=await project(t,()=>{},27,29)
    await assert.rejects(f.run(q=>q.tool!=='CreateOffice'),/用户拒绝/)
    assert.equal(fs.readFileSync(f.first,'utf8'),draft('林缘',1,27))
    if(change==='removed')fs.unlinkSync(f.first)
    else fs.writeFileSync(f.first,draft('林缘',1,24))
    await assert.rejects(f.run(undefined,{retry:true}),/草稿与上次核对记录不符/)
    await assert.rejects(f.run(),/草稿与上次核对记录不符/)
    assert.equal(f.requests.length,3)
    assert.equal(f.approvals.length,4)
    if(change==='removed')assert(!fs.existsSync(f.first))
    else assert.equal(fs.readFileSync(f.first,'utf8'),draft('林缘',1,24))
    assert(!fs.existsSync(f.output))
  })
}

test('retry does not transfer a chapter plan across models, edited instructions or read-only permissions',async t=>{
  const f=await project(t,()=>{})
  await assert.rejects(f.run(()=>false),/用户拒绝/)
  await assert.rejects(f.run(undefined,{retry:true,overrides:{readOnly:()=>true}}))
  await assert.rejects(f.run(undefined,{retry:true,overrides:{model:'other:local'}}))
  await assert.rejects(f.run(undefined,{retry:true,edited:f.prompt.replace('林缘','新章')}))
  assert.equal(f.requests.length,1)
  assert.equal(f.approvals.length,1)
  assert(!fs.existsSync(f.first))
  assert(!fs.existsSync(f.output))
})
