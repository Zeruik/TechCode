import {useRef,useState,useMemo,useEffect} from 'react'
import {Paperclip,Folder,MessagesSquare,Monitor,Puzzle,Globe,ArrowUpRight,ChevronRight,X,FileText,Image,LoaderCircle} from 'lucide-react'
import {checkMedia,checkSecrets,sites,invalid,tooBig,maxLetters,picture,office,noVision,attachmentBlocks} from './attachments.mjs'
import {tr} from './i18n.mjs'
import {estimate} from './context.mjs'
import {Video} from './video.jsx'
import {decode} from './doc-formats.jsx'
import {call,Dialog,IconBtn,basename} from './widgets.jsx'
import './media.css'

const url=m=>'data:image/jpeg;base64,'+m.image
function plain(n){
  if(typeof n==='string'||typeof n==='number')return String(n)
  if(Array.isArray(n))return n.map(plain).join('')
  if(!n?.props)return ''
  const t=plain(n.props.children)
  if(n.type==='td')return t.trim()+'\t'
  return t+(['p','br','tr','div'].includes(n.type)?'\n':'')
}
async function extract(ext,bytes){
  let text=''
  function append(v){if(text.length+v.length>maxLetters)throw Error(tooBig);text+=v}
  if(ext==='pdf'){
    const address='techcode://desktop/pdf.js',lib=await import(address)
    lib.GlobalWorkerOptions.workerSrc='techcode://desktop/worker-pdf.js'
    const task=lib.getDocument({data:bytes,isEvalSupported:false,useSystemFonts:true,disableAutoFetch:true,useWasm:false,maxImageSize:25000000})
    const timer=setTimeout(()=>task.destroy(),20000)
    try{
      const pdf=await task.promise
      if(pdf.numPages>300)throw Error(tooBig)
      for(let i=1;i<=pdf.numPages;i++){
        const page=await pdf.getPage(i)
        const items=(await page.getTextContent()).items
        if(items.some(item=>item.str?.trim())){
          append('[PDF '+i+' / '+pdf.numPages+']\n')
          for(const item of items)append((item.str||'')+(item.hasEOL?'\n':' '))
          append('\n')
        }
      }
    }finally{clearTimeout(timer);await task.destroy()}
  }else{
    const view=await decode(ext,bytes)
    if(view.slides){
      for(const slide of view.slides){
        append('[Slide '+slide.page+' / '+view.slides.length+']\n')
        for(const shape of slide.shapes)append(JSON.stringify({id:shape.id,name:shape.name,role:shape.role,text:shape.lines.join('\n')})+'\n')
      }
    }else if(view.sheets){
      for(const sheet of view.sheets){
        append('['+sheet.name+']\n')
        for(const [row,cells] of sheet.get())append(row+'\t'+cells.join('\t')+'\n')
      }
    }else for(const p of view.blocks)append(plain(p))
  }
  if(!text.trim())throw Error('未提取到文字。扫描件请用截图。')
  return text.trim()
}
async function prepare(file){
  if(file.size>28*1024*1024)throw Error('大文件请从加号菜单选择「引用本机文件」。')
  const name=file.name,ext=name.split('.').pop().toLowerCase()
  if(picture.test(name)){
    const h=String.fromCharCode(...new Uint8Array(await file.slice(0,12).arrayBuffer()))
    if(!/^(?:\xff\xd8\xff|\x89PNG|GIF8|RIFF....WEBP)/s.test(h))throw Error(invalid)
    const bitmap=await createImageBitmap(file)
    try{
      const scale=Math.min(1,1536/Math.max(bitmap.width,bitmap.height))
      const canvas=document.createElement('canvas')
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale))
      const ctx=canvas.getContext('2d',{alpha:false})
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
      return {name,image:canvas.toDataURL('image/jpeg',0.91).split(',')[1]}
    }finally{bitmap.close()}
  }
  if(ext==='xls'&&file.size<=8*1024*1024)return {name,raw:new Uint8Array(await file.arrayBuffer()).toBase64()}
  if(!office.test(name)&&file.size>8*1024*1024)throw Error('大文件请从加号菜单选择「引用本机文件」。')
  const bytes=new Uint8Array(await file.arrayBuffer())
  if(office.test(name)){
    try{
      const text=await extract(ext,bytes.slice())
      if(ext==='pdf'&&crypto.subtle){
        const pdfHash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)).toHex()
        return {name,text,pdfHash}
      }
      return {name,text}
    }
    catch(error){if(bytes.length>8*1024*1024)throw error;return {name,raw:bytes.toBase64()}}
  }
  if(/\.(mp4|webm|mov|ogv)$/i.test(name))return {name,raw:bytes.toBase64()}
  let text
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{}
  if(!text?.trim()||text.includes('\0'))return {name,raw:bytes.toBase64()}
  return {name,text}
}
const EMPTY=[]
export function useMedia({key,files,F,locked,notify,M,project,chat,focus}){
  const [drafts,D]=useState(()=>new Map()),[busy,B]=useState(false)
  const picker=useRef(),batch=useRef(),current=useRef({key})
  if(current.current.key!==key)current.current={key}
  const scope=current.current
  const media=drafts.get(key)||EMPTY
  const tokens=useMemo(()=>media.length?estimate(attachmentBlocks(media)):0,[media])
  function change(list,k=key){
    D(old=>{const next=new Map(old);if(list.length)next.set(k,list);else next.delete(k);return next})
  }
  const fail=e=>notify(tr(e.message&&/[\u4e00-\u9fa5]/.test(e.message)?e.message:invalid))
  async function apply(items,paths=files,replace=false){
    if(current.current!==scope)return
    if(batch.current){notify(tr('正在读取附件…'));return}
    if(locked){notify(tr('排队和插入仅支持文字，请先移除附件。'));return}
    batch.current=true;B(true)
    try{
      let list=replace?[]:media
      if(paths.length+list.length+items.length>16)throw Error('每次最多引用 16 个文件。')
      for(const item of items){
        if(current.current!==scope)return
        const input=typeof item==='function'?await item():item
        const result=input instanceof File?await prepare(input):input
        list=checkMedia([...list,result],paths.length)
      }
      if(current.current===scope){change(list);F(paths);focus();return true}
    }catch(e){fail(e)}
    finally{batch.current=false;B(false)}
  }
  function add(names){
    const paths=new Set(files),items=[]
    for(const name of names){
      if(!/^attachments[\\/]import-[^\\/]+[\\/]/.test(name)&&(picture.test(name)||office.test(name)||/\.xls$/i.test(name)))
        items.push(async()=>new File([await call('doc',{project,name})],basename(name)))
      else paths.add(name)
    }
    return apply(items,[...paths])
  }
  const read=(turn,m)=>call('mediaPreview',{chat,turn:turn.id,id:m.id})
  async function preview(m,turn){
    try{
      const data=turn?await read(turn,m):m
      if(current.current===scope)M({type:'media',data,restore:!!turn,source:turn?{chat,turn:turn.id,id:m.id,project}:null,key})
    }catch(e){fail(e)}
  }
  const edit=(t,same)=>apply((t.media||[]).map(m=>()=>read(t,m)),same?t.files:[],true)
  function paste(e){
    const {files}=e.clipboardData
    if(files.length){e.preventDefault();apply(Array.from(files));return}
    const text=e.clipboardData.getData('text/plain')
    try{checkSecrets(text)}catch(error){e.preventDefault();fail(error);return}
    if(text.length>5000&&Array.from(text.slice(0,10002)).length>5000){
      e.preventDefault()
      const now=new Date()
      const time=[now.getHours(),now.getMinutes(),now.getSeconds()].map(v=>String(v).padStart(2,'0')).join('')
      let name='Paste-'+time+'.txt'
      for(let n=2;media.some(m=>m.name===name);n++)name='Paste-'+time+'-'+n+'.txt'
      apply([{text,name}])
    }
  }
  return {hasDraft:drafts.size>0,media,tokens,preview,apply,edit,add,paste,busy,picker,
    clear:k=>{if(current.current.key===k)current.current={key:k};change([],k)},
    remove:m=>change(media.filter(x=>x!==m)),
    drop:e=>{if(e.dataTransfer.files.length){e.preventDefault();apply(Array.from(e.dataTransfer.files))}}}
}
function HistoryImage({m,history}){
  const ref=useRef(null),[src,S]=useState('')
  useEffect(()=>{
    const el=ref.current
    if(!el)return
    let seq=0
    const observer=new IntersectionObserver(([entry])=>{
      const n=++seq
      if(!entry.isIntersecting){S('');return}
      call('mediaThumb',{chat:history.chat,turn:history.turn,id:m.id}).then(v=>{if(seq===n)S(v)}).catch(()=>{if(seq===n)S('')})
    },{rootMargin:'220px'})
    observer.observe(el)
    return ()=>{seq++;observer.disconnect()}
  },[history.chat,history.turn,m.id])
  return <span ref={ref} className="historyImage">{src?<img src={src} alt={m.name} loading="lazy" decoding="async"/>:<Image size={24}/>}</span>
}
export function MediaTags({media=[],preview,remove,busy,vision=true,history}){
  if(!media.length&&!busy)return null
  return <>
    <div className="mediaTags">{media.map((m,i)=><span className={'mediaChip '+(history&&m.kind==='image'?'historyPhoto':'')} key={m.id||i}>
      <button title={m.name} aria-label={m.name} onClick={()=>preview(m)}>
        {m.image?<img src={url(m)} alt=""/>:m.kind==='image'&&history?<HistoryImage m={m} history={history}/>:m.kind==='image'?<Image size={18}/>:<FileText size={18}/>}
        <span className="truncate">{m.name}{(m.raw!=null||m.kind==='binary')&&' · '+(m.size??Uint8Array.fromBase64(m.raw).length)+' B'}</span>
      </button>
      {!!m.verifiedParagraphs&&<small className="wordReceipt" title={tr('写入时已逐段核对正文')}>✓ {m.verifiedParagraphs} {tr('段')}</small>}
      {remove&&<IconBtn icon={X} size={14} label={tr('移除')+' '+m.name} disabled={busy} onClick={()=>remove(m)}/>}
    </span>)}{busy&&<small className="inline"><LoaderCircle size={13}/>正在读取附件…</small>}</div>
    {remove&&!!media.length&&<small className="mediaNote" role="status">
      {media.some(m=>m.raw!=null)?tr('二进制原件仅保存在本机会话。'):!vision&&media.some(m=>m.image)?tr(noVision):tr('点击预览。发送后，本轮模型可见附件内容。')}
      {media.some(m=>office.test(m.name))&&tr('仅提取预览文字，可能不完整。')}
    </small>}
  </>
}
export function MediaPreview({modal,close,uploads,locked}){
  const m=modal.data
  const video=useMemo(()=>m.raw&&/\.(mp4|webm|mov|ogv)$/i.test(m.name)?decode(m.name.split('.').pop().toLowerCase(),Uint8Array.fromBase64(m.raw)).video:null,[m])
  const [saved,setSaved]=useState('')
  return <Dialog title={m.name} close={close} styleName="mediaDialog">
    {office.test(m.name)&&<small>仅提取预览文字，可能不完整。</small>}
    {/\.xlsx$/i.test(m.name)&&<small>可见工作表 · 最多 500 行 × 100 列 · 不计算公式</small>}
    {video?<Video file={video} name={m.name} onFrame={locked?undefined:async frame=>{if(await uploads.apply([frame]))close()}}/>:m.raw!=null?<p>{tr(modal.restore?'已保存到本机会话':'发送后保存到本机会话')}{' · '}{tr('暂无预览')}</p>:m.image?<img alt={m.name} src={url(m)}/>:<pre>{m.text}</pre>}
    {saved&&<p role="status">{saved}</p>}
    <footer>{m.raw!=null&&modal.source&&<button onClick={async()=>{
      try{setSaved(await call('exportBinary',modal.source))}catch(e){setSaved(e.message)}
    }}>{tr('保存到项目')}</button>}<button onClick={close}>关闭</button>
      {modal.restore&&!locked&&<button className="primary" onClick={async()=>{if(await uploads.apply([m]))close()}}>重新添加</button>}
    </footer>
  </Dialog>
}
export function AddMenu({s,act,P,M,pop,uploads}){
  function open(type){P(null);M({type})}
  if(pop.type==='sites')return <>
    <small className="mediaNote">在浏览器打开官网，不授权 AI。</small>
    {Object.keys(sites).map(id=><button key={id} onClick={()=>act('softwareSite',{id})}><span>{id}</span><ArrowUpRight size={15}/></button>)}
    <hr/><button onClick={()=>open('ext')}><Puzzle size={16}/>MCP</button>
  </>
  return <>
    <button onClick={()=>{P(null);uploads.picker.current.click()}}><Paperclip size={16}/>添加文件</button>
    <button onClick={()=>act('attach')}><Folder size={16}/>引用本机文件</button>
    <button onClick={()=>open('share')}><MessagesSquare size={16}/>引用其他对话</button><hr/>
    <button onClick={()=>open('ext')}><Puzzle size={16}/>插件与技能</button>
    {s.computerEnabled&&<button onClick={()=>s.computerActive?act('computer',{kind:'stop'}):open('computer')}><Monitor size={16}/>{s.computerActive?tr('停止共享窗口'):tr('连接应用窗口')}</button>}
    <button onClick={()=>P({...pop,type:'sites'})}><Globe size={16}/><span>在线应用</span><ChevronRight size={15}/></button>
  </>
}
