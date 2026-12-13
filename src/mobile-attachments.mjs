import {createHash} from 'node:crypto'
import {wordParagraphsFromBytes} from './word-reader.mjs'
import {checkMedia,scopePdfs,parsePdfScope} from './attachments.mjs'

// Staged on the paired port only. Do not persist chunks, mobile URIs or original
// document bytes. Store.begin saves the validated preview on accepted turns.
export const chunkSize=16384, byteLimit=1024*1024
const fingerprint=a=>JSON.stringify([a.device,a.project,a.thread??null,a.turn??null,a.revision,a.id])
const ensure=ok=>{if(!ok)throw Error('Invalid phone attachment')}
const ext=name=>/\.(?:txt|md|markdown|csv|tsv|json|log|rst)$/i.test(name)?'text':
  /\.(?:docx|pdf)$/i.test(name)?'document':/\.jpe?g$/i.test(name)?'image':null
const checksum=bytes=>createHash('sha256').update(bytes).digest('hex')

// The picker exports baseline/progressive JPEG, at most 1536 px on either
// edge. Bound decoded dimensions too, without loading an image in the host.
function boundedPhoto(data){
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

async function extract({name,kind,content,bytes,pdfScope},readPdf,signal){
  const data=Buffer.from(content,'base64')
  ensure(data.length===bytes&&data.toString('base64')===content)
  if(kind==='image'){
    boundedPhoto(data)
    return checkMedia([{name,image:content}])
  }
  if(/\.pdf$/i.test(name)){
    ensure(data.subarray(0,5).toString()==='%PDF-'&&readPdf)
    const text=await readPdf(Uint8Array.from(data),/^\d+$/.test(pdfScope)?Number(pdfScope):undefined,signal)
    return scopePdfs(checkMedia([{name,text,pdfHash:checksum(data),pdfScope}]))
  }
  const text=kind==='document'?wordParagraphsFromBytes(data).join('\n'):
    new TextDecoder('utf-8',{fatal:true}).decode(data)
  return checkMedia([{name,text}])
}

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
    ensure(Number.isSafeInteger(bytes)&&bytes>0&&bytes<=byteLimit)
    ensure(Number.isSafeInteger(index)&&index>=0&&typeof chunk==='string'&&chunk.length>0)
    const total=Math.ceil(bytes/3)*4,remaining=total-index*chunkSize
    ensure(chunk.length===Math.min(chunkSize,remaining)&&/^[a-zA-Z0-9+/]+={0,2}$/.test(chunk))
    const key=fingerprint(a)
    const pdfScope=/\.pdf$/iu.test(name)?parsePdfScope(a.pdfScope):undefined
    if(!index){
      checkMedia([{name,text:'check'}])
      this.clear()
      this.file={key,name,kind,bytes,pdfScope,content:'',next:0,controller:new AbortController()}
      this.timer=setTimeout(()=>this.clear(),120000)
      this.timer.unref?.()
    }
    const f=this.file
    ensure(f&&f.key===key&&f.next===index&&name===f.name&&kind===f.kind&&bytes===f.bytes&&f.pdfScope===pdfScope&&!f.finished)
    f.content+=chunk
    f.next++
    if(f.content.length!==total)return {next:f.next}
    f.finished=true
    try{
      const media=await extract(f,this.readPdf,f.controller.signal)
      ensure(f===this.file&&!f.controller.signal.aborted)
      f.upload=checksum(JSON.stringify([key,name,kind,pdfScope,f.content]))
      f.content=''
      f.media=media
      return {next:f.next,upload:f.upload}
    }catch{
      if(f===this.file)this.clear()
      return {issue:'unreadable'}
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
