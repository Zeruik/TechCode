import {pdfOptions} from './pdf-assets.js'
import {useRef,useState,useMemo,useEffect} from 'react'
import {consumeList} from './composer-slot.mjs'
import {ShieldHalf,Paperclip,Folder,MessagesSquare,Monitor,Puzzle,Globe,ArrowUpRight,ChevronRight,X,FileText,Image,LoaderCircle} from 'lucide-react'
import {checkMedia,checkSecrets,sites,invalid,tooBig,maxLetters,picture,office,attachmentBlocks,isPdf,pdfInfo,parsePdfScope,scopePdfs,pdfPage} from './attachments.mjs'
import {tr} from './i18n.mjs'
import {estimate} from './context.mjs'
import {Video} from './video.jsx'
import {clipName,clipBytes} from './attachments.mjs'
import {Film,PhoneCall,Smartphone,ShieldCheck,Presentation} from 'lucide-react'
import {decode} from './doc-formats.jsx'
import {call,Dialog,IconBtn,basename} from './widgets.jsx'
import './media.css'

const url=m=>'data:image/jpeg;base64,'+m.image
const pdfScopeLabel=value=>value==='all'?tr('整份'):value?tr('第 {n} 页').replace('{n}',value):tr('选择页码')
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
    const task=lib.getDocument(pdfOptions(bytes))
    const timer=setTimeout(()=>task.destroy(),20000)
    try{
      const pdf=await task.promise
      if(pdf.numPages>300)throw Error(tooBig)
      for(let i=1;i<=pdf.numPages;i++){
        const page=await pdf.getPage(i)
        const items=(await page.getTextContent()).items
        if(items.some(item=>item.str?.trim())){
          append('[PDF '+i+' / '+pdf.numPages+']\n')
          const body=items.map(item=>(item.str||'')+(item.hasEOL?'\n':' ')).join('')
          append(body.replace(/^\[PDF(?=\s)/gmu,'［PDF'))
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
  if(clipName.test(file.name)&&file.size>clipBytes)throw Error('视频最大 24 MB。请截取片段，或只引用本地文件。')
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
  // A textual engineering project is still a local-only original.
  if(/\.epro$/i.test(name)&&file.size<=8*1024*1024)return {name,raw:new Uint8Array(await file.arrayBuffer()).toBase64()}
  if(ext==='xls'&&file.size<=8*1024*1024)return {name,raw:new Uint8Array(await file.arrayBuffer()).toBase64()}
  if(!office.test(name)&&!clipName.test(name)&&file.size>8*1024*1024)throw Error('大文件请从加号菜单选择「引用本机文件」。')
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
    catch(error){
      if(ext==='pdf')throw Error(error.message===tooBig?tooBig:'PDF 未能提取文字，请检查文件是否加密、损坏或为扫描件。可改发所选页截图。')
      if(bytes.length>8*1024*1024)throw error
      return {name,raw:bytes.toBase64()}
    }
  }
  if(/\.(mp4|webm|mov|ogv)$/i.test(name))return {name,raw:bytes.toBase64()}
  let text
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{}
  if(!text?.trim()||text.includes('\0'))return {name,raw:bytes.toBase64()}
  return {name,text}
}
const EMPTY=[]
export function useMedia({key,files,F,locked,notify,M,project,chat,focus,draft}){
  const [drafts,D]=useState(()=>new Map()),[busy,B]=useState(false)
  const picker=useRef(),batch=useRef(),current=useRef({key})
  if(current.current.key!==key)current.current={key}
  const scope=current.current
  const media=drafts.get(key)||EMPTY
  const tokens=useMemo(()=>{
    try{return media.length?estimate(attachmentBlocks(media.filter(m=>!isPdf(m)||m.pdfScope))):0}
    catch{return 0}
  },[media])
  function change(list,k=key){
    D(old=>{const next=new Map(old);if(list.length)next.set(k,list);else next.delete(k);return next})
  }
  const fail=e=>notify(tr(e.message&&/[\u4e00-\u9fa5]/.test(e.message)?e.message:invalid))
  async function apply(items,paths=files,replace=false,stillCurrent){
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
        if(isPdf(result)){
          if(!result.pdfHash||!result.text)throw Error('旧 PDF 缺少文件校验信息，请重新添加原件。')
          pdfInfo(result)
          if(list.some(m=>isPdf(m)&&(m.pdfHash===result.pdfHash||m.name.normalize('NFC').toLowerCase()===result.name.normalize('NFC').toLowerCase())))
            throw Error('本轮已有同名或重复 PDF，请分别发送。')
        }
        list=checkMedia([...list,result],paths.length)
      }
      if(current.current===scope&&(!stillCurrent||stillCurrent())){change(list);F(paths);focus();return true}
    }catch(e){fail(e)}
    finally{batch.current=false;B(false)}
  }
  function add(names){
    const paths=new Set(files),items=[]
    for(const name of names){
      if(clipName.test(name)||/\.pdf$/iu.test(name)||!/^attachments[\\/]import-[^\\/]+[\\/]/.test(name)&&(picture.test(name)||office.test(name)||/\.xls$/i.test(name)))
        items.push(async()=>new File([await call('doc',{project,name})],basename(name)))
      else paths.add(name)
    }
    return apply(items,[...paths])
  }
  const read=(turn,m)=>call('mediaPreview',{chat,turn:turn.id,id:m.id})
  async function preview(m,turn){
    try{
      const data=turn?await read(turn,m):m
      let suggested
      if(!turn&&isPdf(data)&&!data.pdfScope&&media.filter(isPdf).length===1)try{suggested=pdfPage(draft)}catch{}
      if(current.current===scope)M({type:'media',data,suggested,restore:!!turn,source:turn?{chat,turn:turn.id,id:m.id,project}:null,key})
    }catch(e){fail(e)}
  }
  const edit=(t,stillCurrent)=>apply((t.media||[]).map(m=>()=>read(t,m)),t.files||[],true,stillCurrent)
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
    payload(){
      try{return scopePdfs(media)}
      catch(e){
        const pending=media.find(m=>isPdf(m)&&!m.pdfScope)
        if(pending)preview(pending)
        else fail(e)
        return null
      }
    },
    selectPdf(m,range){
      if(locked||batch.current||!media.includes(m)||current.current!==scope)throw Error('附件或对话已改变，请重新选择。')
      const pdfScope=parsePdfScope(range)
      scopePdfs([{...m,pdfScope}])
      change(media.map(item=>item===m?{...item,pdfScope}:item))
    },
    accepted:nextKey=>D(old=>consumeList(old,key,media,nextKey)),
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
function ResultFile({file,preview}){
  const movie=file.video
  const Icon=movie?Film:Presentation
  const action=movie?'打开视频':'打开演示稿'
  const seconds=movie?.duration
  const measure=movie?Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):
    tr('{n} 页').replace('{n}',String(file.verifiedSlides))
  return <span className="mediaChip resultFile">
    <button title={tr(action)+' · '+file.name} aria-label={file.name} onClick={()=>preview(file)}>
      <span className={'resultIcon '+(movie?'film':'deck')}><Icon size={18}/></span>
      <span className="resultLabel">
        <b className="truncate">{file.name.replace(/\.(?:pptx|mp4|webm)$/iu,'')}</b>
        <small>{tr(action)} · {file.name.split('.').at(-1).toUpperCase()} · {measure}</small>
      </span>
      <ChevronRight size={15}/>
    </button>
  </span>
}
export function MediaTags({media=[],preview,remove,busy,vision=true,history,localArtwork,localMaterial}){
  if(!media.length&&!busy)return null
  return <>
    <div className={'mediaTags'+(!remove&&media.some(m=>m.video||m.verifiedSlides)?' outcomeFiles':'')}>{media.map((m,i)=>!remove&&(m.video||m.verifiedSlides)?
      <ResultFile key={m.id||i} file={m} preview={preview}/>:<span className={'mediaChip '+(history&&m.kind==='image'?'historyPhoto':'')} key={m.id||i}>
      <button title={m.name} aria-label={m.name} onClick={()=>preview(m)}>
        {m.image?<img src={url(m)} alt=""/>:m.kind==='image'&&history?<HistoryImage m={m} history={history}/>:m.kind==='image'?<Image size={18}/>:clipName.test(m.name)?<Film size={18}/>:<FileText size={18}/>}
        <span className="truncate">{m.name}{(m.raw!=null||m.kind==='binary')&&' · '+fileSize(m)}</span>
      </button>
      {isPdf(m)&&!m.raw&&m.kind!=='binary'&&(remove?
        <button className={'pageChip'+(!m.pdfScope?' pending':'')} aria-label={tr('设置页码')+' '+m.name} disabled={busy} onClick={()=>preview(m)} title={pdfScopeLabel(m.pdfScope)}>{pdfScopeLabel(m.pdfScope)}</button>:
        m.pdfScope&&<small className="pageChip" title={pdfScopeLabel(m.pdfScope)}>{pdfScopeLabel(m.pdfScope)}</small>)}
      {!!m.verifiedParagraphs&&<small className="wordReceipt" title={tr('写入时已逐段核对正文')}>✓ {m.verifiedParagraphs} {tr('段')}</small>}
      {remove&&<IconBtn icon={X} size={14} label={tr('移除')+' '+m.name} disabled={busy} onClick={()=>remove(m)}/>}
    </span>)}{busy&&<small className="inline"><LoaderCircle size={13}/>正在读取附件…</small>}</div>
    {remove&&!!media.length&&<small className="mediaNote" role="status">
      {media.some(m=>clipName.test(m.name))&&tr('视频最大 24 MB。原片不会发给模型。能播放时可选取单帧。分享到手机会使用流量。')}
      {media.some(m=>m.raw!=null)&&<>{tr('原件只向模型提供文件名。另附的文字和摘要会随消息发送。')}{' '}</>}
      {localMaterial?tr('本轮在电脑上排版，附件不会发给模型。'):localArtwork?tr('按顺序在本机排版。图片不会发给模型。'):media.some(m=>m.raw==null)&&(!vision&&media.some(m=>m.image)?tr('当前模型不能解读图片。要做配图，可说“用这些照片做个短视频”。'):!media.some(m=>m.raw!=null)||media.some(m=>m.image)?tr('点击预览。发送后，本轮模型可见附件内容。'):null)}
      {media.some(m=>office.test(m.name))&&tr('仅提取预览文字，可能不完整。')}
    </small>}
  </>
}
const fileSize=m=>{
  const n=m.size??(m.raw?m.raw.length*3/4-(m.raw.endsWith('==')?2:m.raw.endsWith('=')?1:0):0)
  return n>=1048576?(n/1048576).toFixed(2)+' MB':n>=1024?Math.ceil(n/1024)+' KB':n+' B'
}
export function ClipPane({modal,close,uploads,locked,covered}){
  const {data:m,source}=modal
  const video=useMemo(()=>decode(m.name.split('.').pop().toLowerCase(),Uint8Array.fromBase64(m.raw)).video,[m])
  const poster=useRef(null)
  const [grant,set]=useState(null),[busy,wait]=useState(false),[note,show]=useState('')
  useEffect(()=>{
    let active=true
    if(source)call('phoneClip',source).then(v=>{if(active)set(v)}).catch(()=>{})
    return ()=>{active=false}
  },[source])
  async function share(){
    if(busy)return
    wait(true)
    try{
      const current=grant||await call('phoneClip',source)
      const value=grant?await call('phoneClip',{...source,key:current.key,allow:!current.allowed,...(!current.allowed&&{poster:poster.current?.()})}):current
      set(value)
      show(!grant?'':tr(value.allowed?'当前手机可接收这份视频。':'已停止共享。已导出的文件仍归对方保管。'))
    }catch(error){set(null);show(error.message)}
    finally{wait(false)}
  }
  return <section className="documents clipPane">
    <header><Film size={16}/><strong className="truncate" title={m.name}>{m.name}</strong>
      <span>{fileSize(m)}</span><IconBtn icon={X} label="关闭视频" onClick={close}/></header>
    <Video file={video} name={m.name} poster={poster} covered={covered} onFrame={locked?undefined:frame=>uploads.apply([frame])}/>
    <div className="clipBody">
      <strong>本地预览</strong>
      <p>视频最大 24 MB。原片不会发给模型。能播放时可选取单帧。共享时可在手机查看当前帧缩略图或接收原件，会使用流量。</p>
      {source&&<>
        {grant&&<div className="clipPeer"><Smartphone size={15}/>{tr('设备')} {grant.device}
          {grant.allowed&&<ShieldCheck size={16}/>}</div>}
        <div className="clipActions">
          <button className="btn primary" disabled={busy} onClick={share}>{tr(!grant?'检查手机连接':grant.allowed?'停止共享':'发给当前手机')}</button>
          <button className="btn" disabled={busy} onClick={async()=>{
            try{show(await call('exportBinary',source))}catch(error){show(error.message)}
          }}>保存到项目</button>
          {!locked&&<button className="btn" onClick={()=>uploads.apply([m])}>重新添加</button>}
        </div>
      </>}
      <small role="status">{note}</small>
    </div>
  </section>
}
function BoardPreview({file,stored,add}){
  const [outline,set]=useState(null),[reading,busy]=useState(false)
  async function inspect(){
    if(reading)return
    busy(true)
    try{set(await call('boardOutline',{name:file.name,raw:file.raw}))}
    catch{set({issue:'unreadable'})}
    finally{busy(false)}
  }
  const issue=outline?.issue&&tr(({format:'未找到支持的工程清单。',limit:'工程清单超过 512 KB，已停止读取。',unreadable:'无法校验工程清单，请检查文件是否损坏或加密。'})[outline.issue])
  const rows=outline&&!issue?[
    ['原理图',outline.schematics,outline.schematicLabels],
    ['图纸页数',outline.pages,[]],['PCB',outline.pcbs,outline.pcbLabels]
  ]:[]
  const summary=rows.map(([label,n])=>tr(label)+'  '+n).join('\n')
  return <section className="boardSummary" aria-busy={reading}>
    <header><strong>EasyEDA Pro · .epro</strong><small>{tr(stored?'已保存到本机会话':'发送后保存到本机会话')}</small></header>
    <p>{tr('仅读取本机清单，不运行工程。统计摘要不含原件和对象名。')}</p>
    {!outline?<button className="btn" disabled={reading} onClick={inspect}>{tr('查看工程清单')}</button>
      :issue?<div role="alert">{issue}</div>:<>
        <dl>{rows.map(([label,n,names])=><div key={label}><dt>{tr(label)}</dt><dd>{n}</dd>
          {!!names.length&&<small>{names.join(' · ')}</small>}</div>)}</dl>
        {add&&<button className="btn" onClick={()=>add({name:'EDA-summary.txt',text:'EasyEDA Pro · project.json\n'+summary})}>
          {tr('将统计摘要添加到草稿')}</button>}
      </>}
    {outline?.digest&&<small>SHA-256　{outline.digest}</small>}
  </section>
}

export function MediaPreview({modal,close,uploads,locked}){
  const m=modal.data
  const [range,setRange]=useState(m.pdfScope==='all'?'':m.pdfScope||String(modal.suggested||''))
  const [whole,setWhole]=useState(m.pdfScope==='all')
  const [issue,setIssue]=useState('')
  const pdf=isPdf(m)&&!!m.pdfHash&&!!m.text
  const details=useMemo(()=>{if(pdf)try{return pdfInfo(m)}catch{return null}},[m,pdf])
  const editable=!!details&&!modal.restore&&!locked
  let excerpt,problem
  if(editable&&(whole||range.trim()))try{excerpt=scopePdfs([{...m,pdfScope:whole?'all':range}])[0].text}
  catch(error){problem=error.message}
  function accept(){
    try{uploads.selectPdf(m,whole?'all':range);close()}
    catch(error){setIssue(error.message)}
  }
  const video=useMemo(()=>m.raw&&/\.(mp4|webm|mov|ogv)$/i.test(m.name)?decode(m.name.split('.').pop().toLowerCase(),Uint8Array.fromBase64(m.raw)).video:null,[m])
  const [saved,setSaved]=useState('')
  return <Dialog title={m.name} close={close} styleName="mediaDialog">
    {editable&&<section className="pdfPages">
      <div><strong>{tr('PDF · 共 {n} 页').replace('{n}',details.total)}</strong><span>本次发送范围</span></div>
      <div><input aria-label={tr('仅这些页')} type="text" placeholder={tr('仅这些页，如 2 或 2,4-6')} value={range}
        maxLength={1200} onFocus={()=>setWhole(false)} onChange={e=>{setWhole(false);setRange(e.target.value);setIssue('')}}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&excerpt)accept()}}/>
        <button aria-pressed={whole} disabled={!details.complete} onClick={()=>{setWhole(!whole);setIssue('')}}>{tr('整份')}</button></div>
      {!details.complete&&<small>仅可选已保留文字的页面。扩大范围请重新添加原件。</small>}
      <small>只发送所选页的文字。项目原件仍受独立的文件、终端等工具权限控制。</small>
      {(issue||problem)&&<div role="alert">{tr(issue||problem)}</div>}
    </section>}
    {pdf&&modal.restore&&<small>{tr('本轮范围 ·')} {m.pdfScope?pdfScopeLabel(m.pdfScope):tr('旧附件未记录页码')}</small>}
    {office.test(m.name)&&<small>仅提取预览文字，可能不完整。</small>}
    {/\.xlsx$/i.test(m.name)&&<small>可见工作表 · 最多 500 行 × 100 列 · 不计算公式</small>}
    {m.raw&&/\.epro$/i.test(m.name)?<BoardPreview file={m} stored={modal.restore} add={locked?undefined:async row=>{
      if(uploads.media.some(x=>/^EDA-summary(?:-\d+)?\.txt$/.test(x.name)&&x.text===row.text)){setSaved(tr('草稿已有同名附件。'));return}
      for(let i=2;uploads.media.some(x=>x.name===row.name);i++)row.name='EDA-summary-'+i+'.txt'
      if(await uploads.apply([row]))close()
    }}/>:video?<Video file={video} name={m.name} onFrame={locked?undefined:async frame=>{if(await uploads.apply([frame]))close()}}/>:m.raw!=null?<p>{tr(modal.restore?'已保存到本机会话':'发送后保存到本机会话')}{' · '}{tr('暂无预览')}</p>:m.image?<img alt={m.name} src={url(m)}/>:<pre>{editable?excerpt||tr('选择页码后可在这里预览发送内容。'):m.text}</pre>}
    {saved&&<p role="status">{saved}</p>}
    <footer>{m.raw!=null&&modal.source&&<button className="btn" onClick={async()=>{
      try{setSaved(await call('exportBinary',modal.source))}catch(e){setSaved(e.message)}
    }}>{tr('保存到项目')}</button>}<button className="btn" onClick={close}>关闭</button>
      {modal.restore&&!locked&&<button className="btn primary" onClick={async()=>{if(await uploads.apply([m]))close()}}>重新添加</button>}
      {editable&&<button className="btn primary" disabled={!excerpt} onClick={accept}>应用页码</button>}
    </footer>
  </Dialog>
}
export function AddMenu({s,act,P,M,pop,uploads,omitMemory,hideTurn,draftKey}){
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
    <button onClick={()=>{P(null);M({type:'voiceRoom',key:draftKey})}}><PhoneCall size={16}/>语音对话</button>
    <button aria-pressed={omitMemory} title="保留聊天记录，跳过自动摘要和后续模型上下文" onClick={()=>{P(null);hideTurn(!omitMemory)}}><ShieldHalf size={16}/>本轮不计入记忆{omitMemory?' ✓':''}</button>
    <button onClick={()=>open('ext')}><Puzzle size={16}/>插件与技能</button>
    {s.computerEnabled&&<button onClick={()=>s.computerActive?act('computer',{kind:'stop'}):open('computer')}><Monitor size={16}/>{s.computerActive?tr('停止共享窗口'):tr('连接应用窗口')}</button>}
    <button onClick={()=>P({...pop,type:'sites'})}><Globe size={16}/><span>在线应用</span><ChevronRight size={15}/></button>
  </>
}
