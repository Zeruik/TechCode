import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {PhoneUploads,chunkSize,byteLimit} from '../src/mobile-attachments.mjs'
import {makeOffice} from '../src/create-office.mjs'
import {runAgent} from '../src/framework.mjs'
import {TaskPort} from '../src/task-port.mjs'

const scope=()=>({v:1,device:'bound',project:'p',thread:'t',turn:'one',revision:'current',id:randomUUID()})
function pieces(name,kind,bytes){
  const encoded=bytes.toString('base64'),entry={...scope(),name,kind,bytes:bytes.length,...(name.endsWith('.pdf')?{pdfScope:'2'}:{})}
  return Array.from({length:Math.ceil(encoded.length/chunkSize)},(_,index)=>({...entry,index,chunk:encoded.slice(index*chunkSize,(index+1)*chunkSize)}))
}
test('attachment content is ordered, bounded, scoped, ephemeral and consumed once',async()=>{
  const u=new PhoneUploads(),raw=Buffer.from('正文 1234 '.repeat(1800))
  const [first,second]=pieces('原件.md','text',raw)
  await assert.rejects(u.add(second))
  assert.deepEqual(await u.add(first),{next:1})
  for(const key of ['device','project','thread','turn','revision','id','name','kind','bytes'])
    await assert.rejects(u.add({...second,[key]:'other'}))
  assert.throws(()=>u.take(first))
  const end=await u.add(second)
  assert.match(end.upload,/^[a-f0-9]{64}$/)
  for(const key of ['device','project','thread','turn','revision','id','upload'])
    assert.throws(()=>u.take({...first,...end,[key]:'other'}))
  assert.deepEqual(u.take({...first,...end}),[{name:first.name,text:raw.toString()}])
  assert.throws(()=>u.take({...first,...end}))
  await u.add(first)
  u.cancel(first)
  await assert.rejects(u.add(second))
})
test('phone document extraction reads DOCX and uses the isolated desktop PDF reader',async()=>{
  const u=new PhoneUploads((bytes,page,signal)=>{
    assert(!signal.aborted)
    assert.equal(Buffer.from(bytes).toString(),'%PDF-fixture')
    return '[PDF 2 / 2]\n梨花'
  })
  const doc=Buffer.from(makeOffice({file_path:'draft.docx',paragraphs:['第一段','第二段']}).bytes)
  for(const [name,bytes,match] of [['文档.docx',doc,/第一段\n第二段/],['文档.pdf',Buffer.from('%PDF-fixture'),/梨花/]]){
    const [entry]=pieces(name,'document',bytes)
    const {upload}=await u.add(entry)
    const [media]=u.take({...entry,upload})
    assert.match(media.text,match)
    assert(!media.raw)
    if(name.endsWith('.pdf'))assert.match(media.pdfHash,/^[a-f0-9]{64}$/)
  }
})
test('reject paths, secrets, invalid UTF8, corrupt PDF, invalid image and oversize',async()=>{
  const u=new PhoneUploads()
  for(const [name,bytes,kind='text'] of [['x.txt',Buffer.from([255,255])],['x.docx','bad','document'],['x.jpg','bad','image'],['x.pdf','bad','document'],['x.md','Bearer '+'q'.repeat(19)]]){
    const [p]=pieces(name,kind,Buffer.from(bytes))
    assert.deepEqual(await u.add(p),{issue:'unreadable'})
    assert(!u.file)
  }
  const [p]=pieces('ok.md','text',Buffer.from('valid'))
  for(const changes of [{name:'../x.md'},{name:'.env.txt'},{name:'test.exe'},{bytes:byteLimit+1},{index:-1},{id:'bad'}])
    await assert.rejects(u.add({...p,...changes}))
})
test('standalone conversations and normal projects sharing a directory have distinct scopes',()=>{
  const root='/example',normal={id:'a',project:root,turns:[{id:'t'}]},other={...normal,id:'b',standalone:true}
  const history=new Map([['a',normal],['b',other]])
  const store={prefs:{projects:[root]},history,get:id=>history.get(id)},jobs={get:()=>null}
  const init={store,jobs,root,valid:()=>true,device:'d',ledger:{id:'test'}}
  const p=new TaskPort(init),s=new TaskPort({...init,allowStandalone:true})
  const list=port=>port.handle({op:'thread.list',device:'d',v:1}).rows.map(r=>r.id)
  assert.notEqual(p.project,s.project)
  assert.deepEqual(list(p),['a'])
  assert.deepEqual(list(s),['b'])
  for(const [port,thread] of [[p,'b'],[s,'a']])
    assert.throws(()=>port.handle({op:'thread.history',device:'d',v:1,project:port.project,thread}))
  store.prefs.projects=[]
  assert.throws(()=>list(p))
  assert.deepEqual(list(s),['b'])
  s.valid=()=>false
  assert.throws(()=>list(s))
})
test('mobile pure chat excludes project, tool receipts and plugins and rejects unsolicited tool calls',async()=>{
  for(const rogue of [false,true]){
    const prompt=rogue?'/分工 写文件':'/联网 给我解释这篇文档'
    const requests=[],events=[]
    const result=runAgent({chatOnly:true,mode:'review',project:'hidden-project',prompt,
      team:{enabled:true},skills:[{name:'hidden-skill'}],memory:'hidden-memory',chatMemory:'hidden-chat',
      turns:[{prompt:'early message',items:[{kind:'tool',summary:'hidden-receipt',done:true,patch:{after:'secret'}},{kind:'text',content:'prior answer'}]},{prompt,items:[]}],
      mediaInput:[{name:'note.md',text:'selected reference'}],controller:new AbortController(),
      provider:'openai',model:'gpt-6.2-astra',key:'sk-'+'Q'.repeat(40),effort:'high',emit:e=>events.push(e),
      request:async(_url,{body})=>{
        requests.push(body)
        const output=rogue?[{type:'function_call',name:'Write',call_id:'fixture',arguments:'{}'}]:
          [{type:'message',role:'assistant',content:[{type:'output_text',text:'response'}]}]
        return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
      }})
    if(rogue)await assert.rejects(result,/纯聊天/)
    else await result
    assert.equal(requests.length,1)
    assert.equal(JSON.parse(requests[0]).tools?.length||0,0)
    assert.match(requests[0],/selected reference/)
    assert.match(requests[0],/prior answer/)
    assert.doesNotMatch(requests[0],/hidden-/)
    assert(!events.some(e=>e.type==='tool'))
  }
})
