import {pageWords,selectedExcerpt} from './page-words.mjs'
import {tr} from './i18n.mjs'
import {paintPage} from './page-frame.mjs'
import {Video} from './video.jsx'
import {Intent,MapSlide} from './intent.jsx'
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
function PageFrame({pdf,page,width,zoom,retry}){
  const canvas=useRef(),[state,ready]=useState('loading')
  useLayoutEffect(()=>paintPage({pdf,page,width,zoom,ratio:devicePixelRatio,canvas:canvas.current,
    finish:ok=>ready(ok?'shown':'failed')}),[pdf,page,width,zoom])
  return <div className="paperWell" aria-busy={state==='loading'}>
    {state==='loading'&&<span role="status">正在加载</span>}
    {state==='failed'&&<div className="pageRetry">
      <span role="alert">本页暂时无法显示。</span>
      <button className="inline" onClick={retry}><RefreshCw size={15}/>重试</button>
    </div>}
    <canvas ref={canvas} aria-hidden={state!=='shown'} style={state==='shown'?undefined:{display:'none'}}/>
  </div>
}
function PageText({pdf,page,zoom,write,notify,retry}){
  const [result,setResult]=useState(null),node=useRef()
  useEffect(()=>pageWords({pdf,page,finish:setResult}),[pdf,page])
  const reason=result?.error
  const selected=()=>{
    const text=selectedExcerpt(node.current,window.getSelection())
    if(!text)return notify('请先在预览区选中文字')
    write(text,page)
  }
  return <div className="paperWell pageWords" aria-busy={!result}>
    {!result?<span role="status">正在读取…</span>:reason?<p role="alert">
      {tr(reason==='empty'?'本页没有可提取的文字。':reason==='long'?'本页文字过长，请改用文件引用。':'本页暂时无法显示。')}
      {reason==='failed'&&<button className="inline" onClick={retry}><RefreshCw size={15}/>重试</button>}
    </p>:<>
      <div className="pageWordBar">
        <strong>{tr('第 {n} 页').replace('{n}',page)}</strong>
        <button onMouseDown={e=>e.preventDefault()} onClick={selected} title="将选中的预览文字加入输入框">摘录</button>
        <button onClick={()=>write(result.text,page)}>摘录本页</button>
      </div>
      <small>仅在本机预览。文字顺序可能与原页不同。</small>
      <pre ref={node} tabIndex={0} style={{fontSize:(zoom||1)*15}}>{result.text}</pre>
    </>}
  </div>
}
function Pdf({bytes,width,zoom,words,write,notify}){
  const [pdf,D]=useState(null),[page,P]=useState(1),[error,E]=useState(''),[attempt,again]=useState(0)
  useEffect(()=>{
    let alive=true,task
    const stop=()=>{
      if(!alive)return
      alive=false
      clearTimeout(timer)
      task?.destroy().catch(()=>{})
    }
    const timer=setTimeout(()=>{
      stop()
      E('预览超时。')
    },30000)
    ;(async()=>{
      const address='techcode://desktop/pdf.js',lib=await import(address)
      lib.GlobalWorkerOptions.workerSrc='techcode://desktop/worker-pdf.js'
      if(!alive)return
      task=lib.getDocument({data:bytes.slice(),isEvalSupported:false,useSystemFonts:true,disableAutoFetch:true,useWasm:false,maxImageSize:25000000})
      const doc=await task.promise
      if(alive)D(doc)
    })().catch(()=>{if(alive){stop();E('PDF 已加密或无法预览。')}}).finally(()=>clearTimeout(timer))
    return stop
  },[bytes])
  return <>{pdf&&words?<PageText key={page+':'+attempt} {...{pdf,page,zoom,write,notify}} retry={()=>again(n=>n+1)}/>:pdf?<PageFrame key={[page,width,zoom,attempt].join(':')} {...{pdf,page,width,zoom}} retry={()=>again(n=>n+1)}/>:
    <div className="paperWell"><span role={error?'alert':'status'}>{error||'正在加载'}</span></div>}
    <div className="pageNav"><IconBtn label="上一页" icon={ChevronLeft} disabled={page===1} onClick={()=>P(page-1)}/>
      {page} / {pdf?.numPages||'…'}<IconBtn label="下一页" icon={ChevronRight} disabled={!pdf||page>=pdf.numPages} onClick={()=>P(page+1)}/></div></>
}
function StudioSlide({board}){
  return <svg className="studioSlide" viewBox="0 0 1280 720" width="100%" role="img"
    aria-label={board.ops.find(s=>s.id===2)?.text} style={{display:'block',background:'#'+board.bg}}>
    {board.ops.map((s,n)=>{
      const {x,y,w,h}=s,fill='#'+s.color
      if(s.type==='photo')return <image key={n} x={x} y={y} width={w} height={h} href={s.thumb} preserveAspectRatio="xMidYMid meet"/>
      if(s.type==='text')return <text key={n} fill={fill} fontWeight={s.bold?700:400} fontSize={s.size}
        fontFamily={'Aptos, "Microsoft YaHei", system-ui, sans-serif'}>
        {s.lines.map((line,j)=><tspan key={j} x={x} y={y+h/2+(j-(s.lines.length-1)/2)*1.32*s.size+.35*s.size}>{line}</tspan>)}
      </text>
      if(s.type==='ellipse')return <ellipse key={n} fill={fill} cx={x+w/2} cy={y+h/2} rx={w/2} ry={h/2}/>
      if(s.type==='poly')return <polygon key={n} fill={fill} points={s.points.map(([a,b])=>(x+a*w)+','+(y+b*h)).join(' ')}/>
      return <rect key={n} fill={fill} x={x} y={y} width={w} height={h}/>
    })}
  </svg>
}
function SlideReader({data,zoom,onPage,onText}){
  const {view,checked,changed}=data
  const marked=checked&&view.items.find(row=>row.key===checked)
  const coordinate=row=>'X '+Number((row.rect.x/36000).toFixed(3))+' mm · Y '+Number((row.rect.y/36000).toFixed(3))+' mm'
  return <>
    <div className="pageNav slideNav">
      <IconBtn icon={ChevronLeft} label="上一页" disabled={view.page<=1} onClick={()=>onPage(view.page-1)}/>
      <b>{view.page} / {view.total}</b>
      <IconBtn icon={ChevronRight} label="下一页" disabled={view.page>=view.total} onClick={()=>onPage(view.page+1)}/>
      <button className="inline" onClick={onText}>文字预览</button>
    </div>
    <div className="paperWell rDesk slideRead" key={view.source+':'+view.page}>
      {changed&&<b role="alert" className="rIssue">副本已变化，请重新核对</b>}
      {marked&&<div role="status" className="slideReceipt">
        <strong>已另存并读回</strong><span>#{checked}</span>
        {marked.rect&&<code>{coordinate(marked)}</code>}
      </div>}
      <div style={zoom?{width:zoom*100+'%'}:undefined}>
        {data.board?<StudioSlide board={data.board}/>:<MapSlide view={view} focused={checked}/>}
      </div>
      <small>{data.board?'版式预览 · 字体以办公软件为准':'位置示意 · 仅限本页'}</small>
      {view.items.some(row=>row.kind==='picture'&&!row.thumb)&&<small>部分图片仅显示位置，请按对象编号核对。</small>}
      <ul>{view.items.filter(row=>row.text||row.kind==='picture').map(row=>
        <li key={row.key} className={checked===row.key?'marked':''}>
          <b>{row.text||row.name}</b>
          <small>#{row.key}{row.rect&&' · '+coordinate(row)}</small>
        </li>)}</ul>
    </div>
  </>
}
export function Documents({s,name,files,select,remove,hide,back,add,act,append,notify,intentRequest}){
  const project=s.project,[loaded,V]=useState(null),[seq,N]=useState(0),[zoom,Z]=useState(0),[big,B]=useState(false)
  const node=useRef(),width=useWidth(node)
  const [review,R]=useState(null),[slide,P]=useState(null)
  const canReview=/\.(?:pptx|docx|xlsx)$/i.test(name)
  const presentation=/\.pptx$/i.test(name)
  const scope=JSON.stringify([s.chat,project,name,seq])
  const entry=intentRequest?.project===project&&intentRequest?.thread===s.chat&&intentRequest?.name===name&&intentRequest.readPage
  const active=slide?.scope===scope?slide:entry&&!seq?{scope,page:entry,source:intentRequest.source}:null
  const reading=presentation&&!active?.textOnly
  // Invalidate the previous file synchronously, even when a tab changes
  // while a read is still in flight. Do not combine two document revisions.
  const ticket=JSON.stringify([scope,active])
  const {view,error}=loaded?.ticket===ticket?loaded:{}
  const [wordScope,setWordScope]=useState('')
  const words=scope===wordScope
  const write=(value,page)=>{
    const label=tr('文件摘录 ·')+' '+name+(page?' · '+tr('第 {n} 页').replace('{n}',page):'')
    if(append(label+'\n'+value)!==false)B(false)
  }
  const excerpt=()=>{
    const area=node.current?.querySelector('.sheetBody,.paperWell')
    const value=selectedExcerpt(area,window.getSelection())
    if(value)write(value)
    else notify('请先在预览区选中文字')
  }
  useEffect(()=>{
    const requested=!entry&&intentRequest?.project===project&&intentRequest?.thread===s.chat&&intentRequest?.name===name&&(!seq||intentRequest.localMove)
    R(requested?{scope,page:intentRequest.page,localMove:intentRequest.localMove}:null)
    P(null)
    setWordScope('')
  },[scope,intentRequest])
  useEffect(()=>{
    let live=true
    const reads=new AbortController()
    V(null)
    const load=async()=>{
      if(reading){
        const layout=await call('reviewDesk',{action:'slide',project,thread:s.chat,name,
          page:active?.page,source:active?.source})
        return {layout}
      }
      const bytes=await call('doc',{project,name})
      if(live)return decode(name.split('.').pop().toLowerCase(),bytes,true,reads.signal)
    }
    load().then(view=>live&&V({ticket,view})).catch(e=>live&&V({ticket,error:/[\u3400-\u9fff]/.test(e.message)?e.message:'无法读取文件。'}))
    return ()=>{live=false;reads.abort()}
  },[ticket])
  const position=view?.layout?.view
  // Reveal the active tab horizontally without scrolling the conversation
  // or stealing focus from the next instruction.
  useLayoutEffect(()=>{
    const tab=node.current?.querySelector('.docTabs .sel'),strip=tab?.parentElement
    if(!strip)return
    const box=tab.getBoundingClientRect(),frame=strip.getBoundingClientRect()
    if(box.left<frame.left||box.width>frame.width)strip.scrollLeft+=box.left-frame.left
    else if(box.right>frame.right)strip.scrollLeft+=box.right-frame.right
  },[name,width,files.length,big])
  const showPage=page=>P({scope,page,source:position.source})
  const textOnly=()=>P({scope,textOnly:true})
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
    {review?.scope===scope&&canReview?<Intent key={JSON.stringify([scope,review.page,review.localMove])} {...{s,name,select,act}} firstPage={review.page} localMove={review.localMove} back={()=>R(null)}/>:<>
    <header className="docActions">
      {canReview&&<button className="inline intentToggle" onClick={()=>R({scope,page:position?.page})}><Focus size={15}/>意图锁</button>}
      {presentation&&!reading&&<button className="inline" onClick={()=>P(null)}>位置示意</button>}
      <button className="inline" onClick={()=>{B(false);add([name])}} title="引用文件"><Paperclip size={15}/>引用文件</button>
      {view?.bytes?<button className="inline" aria-pressed={words} onClick={()=>setWordScope(words?'':scope)}>{tr(words?'查看原页':'本页文字')}</button>:
        view&&!view.video&&!view.picture&&!view.svg&&<button title="将选中的预览文字加入输入框" onMouseDown={e=>e.preventDefault()} onClick={excerpt}>摘录</button>}
      <span className="spacer"/>
      <select aria-label="预览缩放" value={zoom} onChange={e=>Z(+e.target.value)}>
        <option value={0}>自动</option>{[.5,.75,1,1.25,1.5,2].map(t=><option key={t} value={t}>{t*100}%</option>)}
      </select>
      <IconBtn label="刷新预览" icon={RefreshCw} onClick={()=>N(seq+1)}/>
      <IconBtn label="在文件夹中显示" icon={FolderOpen} onClick={()=>act('reveal',{name,project})}/>
    </header>
    {error?<div role="alert" className="quiet"><p>{error}</p>{reading&&<button className="inline" onClick={textOnly}>文字预览</button>}</div>:view?.layout?
      <SlideReader data={view.layout} zoom={zoom} onPage={showPage} onText={textOnly}/>:view?<>
      {view.video?<Video key={name} file={view.video} name={name}/>:view.sheets?<Grid sheets={view.sheets} zoom={zoom||1}/>:view.bytes?<Pdf key={scope} bytes={view.bytes} {...{width,zoom,words,write,notify}}/>:<div className="paperWell">
        {view.blocks?<Papers blocks={view.blocks} zoom={zoom||Math.min(1,(width-36)/794)}/>:view.picture||view.svg?<img alt={basename(name)} src={view.svg||view.picture} style={zoom?{zoom}:{maxWidth:'100%',maxHeight:'78vh',objectFit:'contain'}}/>:<div className="mdDoc" style={{zoom:zoom||1}}><Markdown value={view.markdown||''}/></div>}
      </div>}
      <small className="docNote">{view.note} · 本地预览</small>
    </>:<p className="quiet">正在读取…</p>}
    </>}
  </aside>
}
