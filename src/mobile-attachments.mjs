import {createHash} from 'node:crypto'
import {Worker} from 'node:worker_threads'
import {checkMedia,scopePdfs,parsePdfScope,clipName,clipHeader,clipBytes} from './attachments.mjs'

// Staged on the paired port only. Do not persist chunks, mobile URIs or original
// document bytes. Store.begin saves the validated preview on accepted turns.
export const chunkSize=16384, byteLimit=1024*1024, largeChunk=196608
export const officeLimit=16*byteLimit, pdfLimit=64*byteLimit
const idleMs=5*60000, lifetimeMs=30*60000
const fingerprint=a=>JSON.stringify([a.device,a.project,a.thread??null,a.turn??null,a.revision,a.id])
const ensure=ok=>{if(!ok)throw Error('Invalid phone attachment')}
const ext=name=>/\.(?:txt|md|markdown|csv|tsv|json|log|rst)$/i.test(name)?'text':
  /\.(?:docx?|xlsx?|pptx|pdf)$/i.test(name)?'document':/\.jpe?g$/i.test(name)?'image':clipName.test(name)?'video':null
const checksum=bytes=>createHash('sha256').update(bytes).digest('hex')

// The picker exports baseline/progressive JPEG, at most 1536 px on either
// edge. Bound decoded dimensions too, without loading an image in the host.
export function boundedPhoto(data){
  ensure(data.readUInt16BE(0)===0xffd8&&data.readUInt16BE(data.length-2)===0xffd9)
  let frame=false
  for(let i=2;i+4<data.length;){
    ensure(data[i++]===0xff)
    while(data[i]===0xff)i++
    const type=data[i++],length=data.readUInt16BE(i)
    ensure(length>=2&&i+length<data.length-2)
    if(type===0xda)return ensure(frame)
    if(type===0xc0||type===0xc2){
      ensure(!frame&&length>=11)
      const height=data.readUInt16BE(i+3),width=data.readUInt16BE(i+5)
      ensure(height>0&&width>0&&height<=1536&&width<=1536)
      frame=true
    }
    i+=length
  }
  ensure(false)
}

// Only trusted parser code is loaded, with the chosen bytes and extension.
// Do not give it a filename, desktop environment, project or network client.
function officeText(data,ext,signal){
  signal.throwIfAborted()
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./phone-office-worker.mjs',import.meta.url),{
      workerData:{data,ext},env:{},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:96,maxYoungGenerationSizeMb:16},
      stdout:true,stderr:true
    })
    const stop=()=>finish()
    const timeout=setTimeout(stop,10000)
    let settled=false
    function finish(text){
      if(settled)return
      settled=true
      signal.removeEventListener('abort',stop)
      clearTimeout(timeout)
      void worker.terminate()
      if(typeof text==='string'&&!signal.aborted)resolve(text)
      else reject(Error('Invalid document'))
    }
    signal.addEventListener('abort',stop,{once:true})
    worker.once('message',finish)
    worker.once('error',stop)
    worker.once('exit',stop)
  })
}
function selected(scope){
  if(scope==='all')return
  const pages=scope.split(',').flatMap(group=>{
    const [first,last=first]=group.split('-').map(Number)
    return Array.from({length:last-first+1},(_,i)=>first+i)
  })
  if(pages.length>50)throw Object.assign(Error(),{pdfIssue:'pages'})
  return pages.length===1?pages[0]:pages
}
async function extract({name,kind,data,pdfScope},hash,readPdf,signal){
  if(kind==='video'){
    ensure(clipHeader(name,data))
    return checkMedia([{name,raw:data.toString('base64')}])
  }
  if(kind==='image'){
    boundedPhoto(data)
    return checkMedia([{name,image:data.toString('base64')}])
  }
  if(pdfScope){
    ensure(data.subarray(0,5).toString()==='%PDF-'&&readPdf)
    const text=await readPdf(new Uint8Array(data.buffer,data.byteOffset,data.length),selected(pdfScope),signal)
    return scopePdfs(checkMedia([{name,text,pdfHash:hash,pdfScope}]))
  }
  const text=kind==='document'?await officeText(data,name.split('.').at(-1).toLowerCase(),signal):
    new TextDecoder('utf-8',{fatal:true}).decode(data)
  return checkMedia([{name,text}])
}

// One active buffer per paired device, shared across project ports. Keep
// only the preview and block hashes once parsing is complete. All offsets
// refer to the decoded original, never to a concatenated base64 string.
export class PhoneUploads{
  constructor(readPdf){this.readPdf=readPdf}
  clear(){
    clearTimeout(this.timer)
    this.file?.controller.abort()
    this.file=null
  }
  cancel(a){
    if(this.file?.key===fingerprint(a))this.clear()
    return {cancelled:true}
  }
  async add(a){
    const {name,bytes,kind,chunk,index}=a
    ensure(typeof a.id==='string'&&/^[a-f0-9-]{36}$/i.test(a.id))
    ensure(typeof name==='string'&&name.length<=128&&kind&&ext(name)===kind)
    const pdf=/\.pdf$/iu.test(name)
    ensure(pdf||a.pdfScope==null)
    const limit=pdf?pdfLimit:kind==='document'?officeLimit:kind==='video'?clipBytes:byteLimit
    if(kind==='video')ensure(typeof a.sha256==='string'&&/^[a-f0-9]{64}$/.test(a.sha256))
    ensure(Number.isSafeInteger(bytes)&&bytes>0&&bytes<=limit)
    ensure(a.big===undefined||a.big===true&&(bytes>byteLimit||kind==='video'))
    const size=a.big?largeChunk:chunkSize
    const total=Math.ceil(bytes/3)*4,offset=index*(size/4*3)
    ensure(Number.isSafeInteger(index)&&index>=0&&offset<bytes&&typeof chunk==='string')
    ensure(chunk.length===Math.min(size,total-index*size)&&/^[a-zA-Z0-9+/]+={0,2}$/.test(chunk))
    const decoded=Buffer.from(chunk,'base64')
    ensure(decoded.length===Math.min(bytes-offset,size/4*3)&&decoded.toString('base64')===chunk)
    const key=fingerprint(a)
    const pdfScope=pdf?parsePdfScope(a.pdfScope):undefined
    if(!index&&this.file?.key!==key){
      checkMedia([{name,text:'check'}])
      if(pdfScope)try{selected(pdfScope)}catch{return {issue:'pages'}}
      this.clear()
      this.file={key,name,kind,bytes,size,pdfScope,sha256:a.sha256,data:Buffer.alloc(bytes),hashes:[],
        until:Date.now()+lifetimeMs,controller:new AbortController()}
    }
    const f=this.file
    ensure(f&&f.key===key&&name===f.name&&kind===f.kind&&size===f.size&&bytes===f.bytes&&f.pdfScope===pdfScope&&f.sha256===a.sha256)
    ensure(Date.now()<f.until&&index<=f.hashes.length)
    const hash=checksum(decoded)
    if(index<f.hashes.length){
      ensure(f.hashes[index]===hash)
      return offset+decoded.length===bytes?f.result:{next:index+1}
    }
    decoded.copy(f.data,offset)
    f.hashes.push(hash)
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>this.clear(),Math.min(idleMs,f.until-Date.now()))
    this.timer.unref?.()
    if(offset+decoded.length!==bytes)return {next:index+1}
    f.result=this.finish(f)
    return f.result
  }
  async finish(f){
    try{
      const hash=checksum(f.data)
      if(f.kind==='video')ensure(hash===f.sha256)
      const media=await extract(f,hash,this.readPdf,f.controller.signal)
      ensure(f===this.file&&!f.controller.signal.aborted)
      f.upload=checksum(JSON.stringify([f.key,f.name,f.kind,f.pdfScope,hash]))
      f.data=null
      f.media=media
      return {next:f.hashes.length,upload:f.upload,...(f.kind==='video'?{sha256:hash}:{})}
    }catch(err){
      if(f===this.file)this.clear()
      return {issue:['pages','text','encrypted'].includes(err?.pdfIssue)?err.pdfIssue:'unreadable'}
    }
  }
  take(a){
    if(a.upload===undefined){
      ensure(this.file?.key!==fingerprint(a))
      return []
    }
    const f=this.file
    ensure(f?.media&&f.key===fingerprint(a)&&f.upload===a.upload)
    this.clear()
    return f.media
  }
}
