import {Video} from './video.jsx'
import {Intent} from './intent.jsx'
import {Focus} from 'lucide-react'
import {logicKey} from './logic-runtime.mjs'
import {useState,useEffect,useRef,useMemo,useLayoutEffect} from 'react'
import {IconBtn,call,basename} from './widgets.jsx'
import {ArrowLeft,PanelRightClose,X,Paperclip,RefreshCw,FolderOpen,ChevronLeft,ChevronRight,FileText,Maximize2,Minimize2} from 'lucide-react'
import {column,decode} from './doc-formats.jsx'
import {Markdown} from './chat.jsx'
import './documents.css'
export const previewable=name=>/\.(docx?|xlsx|pptx|md|csv|tsv|pdf|png|jpe?g|webp|gif|svg|mp4|webm|ogv|mov)$/i.test(name)
const useWidth=ref=>{
  const [w,W]=useState(430)
  useLayoutEffect(()=>{
    const obs=new ResizeObserver(()=>W(ref.current?.clientWidth||430))
    obs.observe(ref.current);return()=>obs.disconnect()
  },[])
  return w
}
function Papers({blocks,zoom}){
  const ref=useRef(),[pages,P]=useState([blocks])
  useLayoutEffect(()=>{
    const els=[...ref.current.querySelectorAll('.paper>*')],pages=[]
    let i=0,chunk=[],h=0
    for(const node of blocks){
      const el=node&&els[i++],height=el?el.offsetHeight+parseFloat(getComputedStyle(el).marginBottom||0):0
      if((!node||h+height>933)&&chunk.length){pages.push(chunk);chunk=[];h=0}
      if(node){chunk.push(node);h+=height}
    }
    pages.push(chunk);P(pages)
  },[blocks])
  return <div ref={ref} style={{zoom}}>{pages.map((group,i)=><article key={i} className="paper">{group}<span className="folio">{i+1}</span></article>)}</div>
}
function Grid({sheets,zoom}){
  const [tab,T]=useState(0),[page,P]=useState(0)
  const rows=useMemo(()=>{try{return sheets[tab]?.get()}catch{}},[sheets,tab,logicKey('table')])
  if(!rows)return <p className="quiet">无法读取这个工作表。</p>
  const header=Array.from({length:Math.max(1,...rows.map(r=>r[1].length))},(_,i)=>column(i))
  return <>
    <div className="sheetBody" key={tab+'|'+page}><table style={{zoom}}><thead><tr><th/>{header.map(x=><th key={x}>{x}</th>)}</tr></thead>
      <tbody>{rows.slice(page*100,(page+1)*100).map(([num,cells],i)=><tr key={i}><th>{num}</th>{header.map((x,j)=><td key={x} title={cells[j]}>{cells[j]}</td>)}</tr>)}</tbody>
    </table></div>
    <div className="sheetTabs">{sheets.map(({name},i)=><button key={i} className={i===tab?'sel':''} onClick={()=>{T(i);P(0)}}>{name}</button>)}</div>
    <div className="pageNav"><small>最多 500 行 × 100 列 · 大表限约 1.6 万项</small><span className="spacer"/>
      <IconBtn label="上一页" icon={ChevronLeft} disabled={!page} onClick={()=>P(page-1)}/>{page+1}
      <IconBtn label="下一页" icon={ChevronRight} disabled={(page+1)*100>=rows.length} onClick={()=>P(page+1)}/></div>
  </>
}
function Pdf({bytes,width,zoom}){
  const [pdf,D]=useState(null),[page,P]=useState(1),[error,E]=useState(''),canvas=useRef()
  useEffect(()=>{
    let alive=true,task
    ;(async()=>{
      const address='techcode://desktop/pdf.js',lib=await import(address)
      lib.GlobalWorkerOptions.workerSrc='techcode://desktop/worker-pdf.js'
      if(!alive)return
      task=lib.getDocument({data:bytes.slice(),isEvalSupported:false,useSystemFonts:true,disableAutoFetch:true,useWasm:false,maxImageSize:25000000})
      const doc=await task.promise
      if(alive)D(doc)
    })().catch(()=>alive&&E('PDF 已加密或无法预览。'))
    return ()=>{alive=false;task?.destroy()}
  },[bytes])
  useEffect(()=>{
    if(!pdf)return
    let live=true,render
    pdf.getPage(page).then(p=>{
      if(!live)return
      const size=p.getViewport({scale:1})
      const scale=zoom||Math.min((width-28)/size.width,1.6)
      const view=p.getViewport({scale:Math.min(scale*devicePixelRatio,3400/Math.max(size.width,size.height))})
      const c=canvas.current;c.width=view.width;c.height=view.height;c.style.width=size.width*scale+'px'
      render=p.render({canvas:c,viewport:view})
      return render.promise
    }).catch(()=>live&&E('本页暂时无法显示。'))
    return ()=>{live=false;render?.cancel()}
  },[pdf,page,width,zoom])
  return <><div className="paperWell">{error||<canvas ref={canvas}/>}</div>
    <div className="pageNav"><IconBtn label="上一页" icon={ChevronLeft} disabled={page===1} onClick={()=>P(page-1)}/>
      {page} / {pdf?.numPages||'…'}<IconBtn label="下一页" icon={ChevronRight} disabled={!pdf||page>=pdf.numPages} onClick={()=>P(page+1)}/></div></>
}
export function Documents({s,name,files,select,remove,hide,back,add,act,append,notify}){
  const project=s.project,[view,V]=useState(null),[error,E]=useState(''),[seq,N]=useState(0),[zoom,Z]=useState(0),[big,B]=useState(false)
  const node=useRef(),width=useWidth(node)
  const [review,R]=useState(false)
  const canReview=/\.(?:pptx|docx|xlsx)$/i.test(name)
  useEffect(()=>{R(false)},[s.chat,name,project])
  useEffect(()=>{
    let live=true;V(null);E('')
    call('doc',{project,name}).then(bytes=>decode(name.split('.').pop().toLowerCase(),bytes,true))
      .then(v=>live&&V(v)).catch(e=>live&&E(/[\u3400-\u9fff]/.test(e.message)?e.message:'无法读取文件。'))
    return ()=>{live=false}
  },[project,name,seq])
  useEffect(()=>{
    const key=e=>{if(e.key==='Escape'&&big){e.preventDefault();B(false)}}
    addEventListener('keydown',key,true);return()=>removeEventListener('keydown',key,true)
  },[big])
  return <aside ref={node} className={'documents '+(big?'fullDoc':'')}>
    <header><IconBtn label="回到文件目录" icon={ArrowLeft} onClick={back}/>
      <div className="docTabs">{files.map(f=><div className={name===f?'sel':''} key={f}>
        <button className="inline" onClick={()=>select(f)} title={f}><FileText size={15}/><span className="truncate">{basename(f)}</span></button>
        <IconBtn icon={X} size={13} label={'关闭预览 '+f} onClick={()=>remove(f)}/></div>)}</div>
      <IconBtn label={big?'还原预览':'展开预览'} icon={big?Minimize2:Maximize2} onClick={()=>B(!big)}/>
      <IconBtn label="收起预览" icon={PanelRightClose} onClick={hide}/>
    </header>
    {review&&canReview?<Intent key={name+s.chat} {...{s,name,select,act}} back={()=>R(false)}/>:<>
    <header className="docActions">
      {canReview&&<button className="inline intentToggle" onClick={()=>R(true)}><Focus size={15}/>意图锁</button>}
      <button className="inline" onClick={()=>{B(false);add([name])}} title="引用文件"><Paperclip size={15}/>引用文件</button><button title="将选中的预览文字加入输入框" onMouseDown={e=>e.preventDefault()} onClick={()=>{const v=window.getSelection();if(!v?.toString()||!node.current.contains(v.anchorNode))return notify('请先在预览区选中文字');B(false);append('文件摘录 · '+name+'\n'+v.toString())}}>摘录</button><span className="spacer"/>
      <select aria-label="预览缩放" value={zoom} onChange={e=>Z(+e.target.value)}>
        <option value={0}>自动</option>{[.5,.75,1,1.25,1.5,2].map(t=><option key={t} value={t}>{t*100}%</option>)}
      </select>
      <IconBtn label="刷新预览" icon={RefreshCw} onClick={()=>N(seq+1)}/>
      <IconBtn label="在文件夹中显示" icon={FolderOpen} onClick={()=>act('reveal',{name,project})}/>
    </header>
    {error?<p className="quiet">{error}</p>:view?<>
      {view.video?<Video key={name} file={view.video} name={name}/>:view.sheets?<Grid sheets={view.sheets} zoom={zoom||1}/>:view.bytes?<Pdf bytes={view.bytes} width={width} zoom={zoom}/>:<div className="paperWell">
        {view.blocks?<Papers blocks={view.blocks} zoom={zoom||Math.min(1,(width-36)/794)}/>:view.picture||view.svg?<img alt={basename(name)} src={view.svg||view.picture} style={zoom?{zoom}:{maxWidth:'100%',maxHeight:'78vh',objectFit:'contain'}}/>:<div className="mdDoc" style={{zoom:zoom||1}}><Markdown value={view.markdown||''}/></div>}
      </div>}
      <small className="docNote">{view.note} · 本地预览</small>
    </>:<p className="quiet">正在读取…</p>}
    </>}
  </aside>
}
