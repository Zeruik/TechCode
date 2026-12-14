import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {PhoneUploads,largeChunk,chunkSize} from '../src/mobile-attachments.mjs'
import {TaskPort} from '../src/task-port.mjs'

const MiB=1024**2
const scope=()=>({device:'phone',project:'primary',thread:'chat',turn:'turn',revision:'r',id:randomUUID()})
const content='[PDF 1 / 3]\nprivate-first\n[PDF 2 / 3]\nsecond\n[PDF 3 / 3]\nprivate-last'
const digest=data=>createHash('sha256').update(data).digest('hex')

// Use a stub reader, with real transfer boundaries and unique block contents.
// Keep a single decoded block on the sender side, including for the 64 MiB case.
function sample(bytes=MiB+1,big=true){
  const meta={...scope(),name:'读本.PDF',kind:'document',bytes,pdfScope:'2',...(big?{big}:{})}
  const width=(big?largeChunk:chunkSize)*3/4
  function block(index){
    const b=Buffer.alloc(Math.min(width,bytes-index*width),index%253)
    if(!index)b.write('%PDF-test')
    return b
  }
  const part=index=>({...meta,index,chunk:block(index).toString('base64')})
  return {meta,part,block,count:Math.ceil(bytes/width)}
}

test('new and legacy chunks reconstruct exact PDF bytes, scope the text and release the original',async()=>{
  assert.equal(largeChunk,196608)
  assert.equal(chunkSize,16384)
  for(const [bytes,big] of [[64*MiB,true],[MiB+5,false],[MiB,false]]){
    const {meta,part,block,count}=sample(bytes,big)
    const expected=createHash('sha256')
    let seen
    const uploads=new PhoneUploads((data,page,signal)=>{
      seen={size:data.byteLength,hash:digest(data),page,aborted:signal.aborted}
      return content
    })
    let result
    for(let index=0;index<count;index++){
      expected.update(block(index))
      result=await uploads.add(part(index))
      assert.equal(result.next,index+1)
      if(index<count-1)assert.equal(result.upload,undefined)
    }
    const hash=expected.digest('hex')
    assert.deepEqual(seen,{size:bytes,hash,page:2,aborted:false})
    assert.equal(uploads.file.data,null)
    const [media]=uploads.take({...meta,upload:result.upload})
    assert.equal(media.pdfHash,hash)
    assert.equal(media.pdfScope,'2')
    assert.match(media.text,/second/)
    assert.doesNotMatch(media.text,/private/)
    assert.equal(media.raw,undefined)
    assert.throws(()=>uploads.take({...meta,upload:result.upload}))
  }
})

test('limits depend on type, not the transport or caller-provided metadata',async()=>{
  const uploads=new PhoneUploads()
  const {pdfScope,...first}=sample().part(0)
  for(const ext of ['pdf','doc','docx','xls','xlsx','pptx','csv','jpg']){
    const kind=ext==='jpg'?'image':ext==='csv'?'text':'document'
    const bytes=(ext==='pdf'?64:kind==='document'?16:1)*MiB
    const header={...first,name:'sample.'+ext,kind,bytes:bytes+1,...(ext==='pdf'?{pdfScope}:{})}
    await assert.rejects(uploads.add(header))
    assert.ok(!uploads.file)
  }
  await assert.rejects(uploads.add({...first,bytes:MiB,name:'sample.pdf',pdfScope}))
  await assert.rejects(uploads.add({...first,bytes:16*MiB,name:'sample.txt'}))
  await assert.rejects(uploads.add({...first,name:'sample.docx',pdfScope}))
  assert.deepEqual(await uploads.add({...first,name:'sample.docx',bytes:16*MiB}),{next:1})
  uploads.clear()
})

test('lost receipts permit only identical retries, including an in-flight final block',async()=>{
  const {meta,part,count}=sample()
  let resolve,reads=0
  const uploads=new PhoneUploads(()=>{reads++;return new Promise(r=>{resolve=r})})
  const first=part(0),second=part(1)
  await assert.rejects(uploads.add(second))
  await uploads.add(first)
  await assert.rejects(uploads.add(part(2)))
  await assert.rejects(uploads.add({...first,chunk:second.chunk}))
  await assert.rejects(uploads.add({...second,chunk:second.chunk.slice(1)}))
  await assert.rejects(uploads.add({...second,big:undefined,chunk:second.chunk.slice(0,chunkSize)}))
  for(const key of ['device','project','thread','turn','revision','pdfScope','name','id'])
    await assert.rejects(uploads.add({...second,[key]:key==='pdfScope'?'all':key==='id'?randomUUID():'changed'}))
  for(let index=1;index<count-1;index++)await uploads.add(part(index))
  assert.deepEqual(await uploads.add(first),{next:1})
  const last=part(count-1)
  const pending=[uploads.add(last),uploads.add(last)]
  assert.equal(reads,1)
  resolve(content)
  const [a,b]=await Promise.all(pending)
  assert.match(a.upload,/^[a-f0-9]{64}$/)
  assert.deepEqual(a,b)
  assert.deepEqual(await uploads.add(last),a)
  await assert.rejects(uploads.add({...last,chunk:(last.chunk[0]==='A'?'B':'A')+last.chunk.slice(1)}))
  assert.equal(reads,1)
  for(const key of ['device','project','thread','turn','revision','id','upload'])
    assert.throws(()=>uploads.take({...meta,upload:a.upload,[key]:'changed'}))
  assert.equal(uploads.take({...meta,upload:a.upload}).length,1)
})

test('page requests fail closed, and parser errors retain their actionable category',async()=>{
  const first=sample().part(0)
  let reads=0
  const u=new PhoneUploads(()=>{reads++;return content})
  for(const pdfScope of [undefined,'','0','301','5-2'])await assert.rejects(u.add({...first,pdfScope}))
  assert.deepEqual(await u.add({...first,pdfScope:'1-51'}),{issue:'pages'})
  assert.equal(reads,0)
  assert.ok(!u.file)
  for(const [reason,issue] of [['pages','pages'],['text','text'],['encrypted','encrypted'],['other','unreadable']]){
    const broken=new PhoneUploads(()=>{throw Object.assign(Error('private information'),{pdfIssue:reason})})
    const {part,count}=sample()
    let last
    for(let i=0;i<count;i++)last=await broken.add(part(i))
    assert.deepEqual(last,{issue})
    assert.equal(broken.file,null)
  }
})

test('another project cannot cancel a transfer, and stale parsing cannot clear a later transfer',async()=>{
  const a=sample(),b=sample()
  let signal,resolve
  const uploads=new PhoneUploads((_bytes,_page,s)=>{
    signal=s
    return new Promise(r=>{resolve=r})
  })
  for(let i=0;i<a.count-1;i++)await uploads.add(a.part(i))
  const pending=uploads.add(a.part(a.count-1))
  uploads.cancel({...a.meta,project:'other'})
  assert.equal(signal.aborted,false)
  uploads.cancel(a.meta)
  assert.equal(signal.aborted,true)
  await uploads.add(b.part(0))
  resolve(content)
  assert.deepEqual(await pending,{issue:'unreadable'})
  await assert.rejects(uploads.add(a.part(a.count-1)))
  assert.deepEqual(await uploads.add(b.part(1)),{next:2})
  uploads.clear()
})

test('a revoked pairing, missing provider or changed draft cannot append or cancel previous blocks',async()=>{
  let enabled=true,ready=true
  const root='/synthetic'
  const port=new TaskPort({device:'phone',root,control:true,ledger:{id:'device'},
    jobs:{},store:{prefs:{projects:[root]},history:new Map()},valid:()=>enabled,
    menu:()=>({providers:ready?['local']:[]})})
  const target={device:'phone',project:port.project,thread:null,turn:null,v:1}
  const {revision}=port.handle({...target,op:'thread.draft'})
  const {part}=sample()
  const request=index=>({...part(index),...target,op:'attachment.add',revision})
  assert.deepEqual(await port.handle(request(0)),{next:1})
  for(const change of [{device:'stranger'},{project:'wrong'},{revision:'stale'}]){
    assert.throws(()=>port.handle({...request(1),...change}))
    assert.throws(()=>port.handle({...request(1),op:'attachment.cancel',...change}))
  }
  enabled=false
  assert.throws(()=>port.handle(request(1)))
  enabled=true
  ready=false
  assert.throws(()=>port.handle(request(1)))
  ready=true
  port.control=false
  assert.throws(()=>port.handle(request(1)))
  port.control=true
  assert.deepEqual(await port.handle(request(1)),{next:2})
  port.handle({...request(1),op:'attachment.cancel'})
  await assert.rejects(port.handle(request(2)))
})

test('long PDFs read only normalized page numbers, including page 300',async()=>{
  const {part,meta,count}=sample()
  let pages
  const u=new PhoneUploads((_bytes,selected)=>{
    pages=selected
    return selected.map(i=>'[PDF '+i+' / 300]\npage '+i).join('\n')
  })
  let last
  for(let i=0;i<count;i++)last=await u.add({...part(i),pdfScope:'300，2, 4–6, 5'})
  assert.deepEqual(pages,[2,4,5,6,300])
  const [media]=u.take({...meta,upload:last.upload})
  assert.equal(media.pdfScope,'2,4-6,300')
  assert.match(media.text,/page 300$/)
})
