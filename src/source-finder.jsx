import {useEffect,useRef,useState} from 'react'
import {Search,Check,FileText,BookOpen} from 'lucide-react'
import {call} from './widgets.jsx'
import {tr} from './i18n.mjs'
import './source-finder.css'

function Browser({s}){
  const [view,opened]=useState(null),[folders,select]=useState([]),[pdf,includePdf]=useState(false),[memory,includeNotes]=useState(true)
  const [term,query]=useState(''),[response,display]=useState(null),[busy,wait]=useState(false),[error,warn]=useState('')
  const [checked,confirm]=useState(''),[epoch,reload]=useState(0)
  const [related,setRelated]=useState(false)
  const counter=useRef(0),scope=useRef(0),results=useRef(null)
  const close=id=>{if(id)call('lookupClose',{id}).catch(()=>{})}
  useEffect(()=>{
    let live=true,id
    call('lookupOpen',{chat:s.chat,project:s.project}).then(data=>{
      id=data.id
      if(live){scope.current=0;opened(data)}
      else close(id)
    }).catch(e=>{if(live)warn(e.message)})
    return ()=>{live=false;counter.current++;close(id)}
  },[epoch,s.chat,s.project])

  useEffect(()=>{
    if(!response&&!error)return
    const target=results.current?.querySelector('article')??results.current
    if(target){
      const frame=requestAnimationFrame(()=>target.scrollIntoView({block:'nearest',inline:'nearest'}))
      return ()=>cancelAnimationFrame(frame)
    }
  },[response,error])

  function clear(){
    const n=++counter.current
    if(view&&(response||busy)){
      // Discard every hit at the IPC boundary, including responses still in flight.
      const id=view.id,epoch=++scope.current
      call('lookupInvalidate',{id,epoch}).catch(()=>false).then(ok=>{
        if(!ok&&n===counter.current){close(id);opened(null);warn(tr('来源或检索范围已变化。请重新打开并核对。'))}
      })
    }
    wait(false);confirm('');display(null);warn('')
  }
  function reset(){
    clear();opened(null);select([]);includePdf(false);reload(v=>v+1)
  }
  async function search(e,hit){
    e?.preventDefault()
    if(!view||busy||!term.trim()||!memory&&!pdf&&!folders.length)return
    const n=++counter.current
    wait(true);confirm('');warn('')
    if(!hit)display(null)
    try{
      const result=hit?await call('lookupCheck',{id:view.id,epoch:scope.current,hit}):
        await call('lookupQuery',{id:view.id,epoch:scope.current,roots:folders,memory,pdf,related,query:term})
      if(n!==counter.current)return
      if(hit)confirm(result.id)
      else display(result)
    }catch(err){
      if(n===counter.current){display(null);warn(err.message)}
    }finally{if(n===counter.current)wait(false)}
  }
  const eligible=memory||pdf||folders.length>0
  return <>
    <p className="fine">只在这台电脑检索，不会加入模型上下文。关闭面板即收回目录选择。</p>
    {view&&<form onSubmit={search}>
      <fieldset disabled={busy} style={{padding:0,border:0,margin:0,minWidth:0}}>
        <label className="toggle"><input type="checkbox" checked={memory} onChange={e=>{clear();includeNotes(e.target.checked)}}/>项目记忆</label>
        {s.chat&&<label className="toggle"><input type="checkbox" checked={pdf} onChange={e=>{clear();includePdf(e.target.checked)}}/>本对话最近 8 份 PDF 的已选页</label>}
        {view.roots.map(({id,dir})=><label key={id} className="toggle" style={{overflowWrap:'anywhere'}}>
          <input type="checkbox" checked={folders.includes(id)}
            onChange={e=>{clear();select(e.target.checked?[...folders,id]:folders.filter(k=>k!==id))}}/>
          <span dir="auto">{dir}</span>
        </label>)}
        <p className="fine">目录只读 UTF-8 的 TXT 和 Markdown，单个文件最多 512 KB。跳过隐藏目录、链接和敏感内容。</p>
        <label className="toggle"><input type="checkbox" checked={related} onChange={e=>{clear();setRelated(e.target.checked)}}/>包含常用近义词</label>
        <div className="lookupBar">
          <div className="inputField"><Search size={15}/><input type="search" maxLength={100} aria-label={tr('查找来源')} value={term}
            onChange={e=>{clear();query(e.target.value)}} placeholder={tr('文件名或原文片段')}/></div>
          <button className="btn primary" type="submit" disabled={!eligible||!term.trim()}>查找来源</button>
        </div>
        {related&&<p className="fine">空格分隔 2 至 5 个词，每词至少两个字。仅匹配同一来源中包含全部词的结果，原文优先。</p>}
      </fieldset>
    </form>}
    {busy&&<div role="status"><span className="fine">正在核对本机来源…</span> <button type="button" className="btn" onClick={clear}>取消</button></div>}
    {error&&<div ref={results} role="alert"><p className="fine">{error}</p>
      <button className="btn" onClick={reset}>重新选择</button></div>}
    {response&&<div ref={results} aria-live="polite">
      {!response.rows.length&&<p className="fine">未找到匹配的来源</p>}
      {response.partial&&<p className="fine">只显示部分结果。有内容未读取或超过检索上限。</p>}
      {response.rows.map(row=>{
        const base=view.roots.find(r=>r.id===row.root)
        return <article key={row.id} className="lookupResult">
          <div className="lookupHeading">
            <b>{row.kind==='memory'?<BookOpen size={15}/>:<FileText size={15}/>} {row.name||tr('项目记忆')}</b>
            <span className="fine" dir="ltr">
            {row.page&&<>P{row.page} · </>}{row.byName?tr('名称'):('L'+row.line)} · #{row.version.slice(0,12)}
            {row.matches&&<> · {tr('匹配词')} {row.matches.join(' + ')}</>}
            {row.related&&<> · {tr('匹配词')} “{row.related}”</>}
            </span>
          </div>
          {base&&<div className="fine lookupPath" dir="auto">{base.dir}</div>}
          <p dir="auto">{row.excerpt}</p>
          <button type="button" className="link" disabled={busy} onClick={()=>search(null,row.id)}>
            {checked===row.id?<><Check size={14}/>已核对版本</>:'重新核对来源'}
          </button>
        </article>
      })}
    </div>}
  </>
}

export function SourceFinder({s}){
  const [open,set]=useState(false)
  return <details className="box tcLookup" onToggle={e=>set(e.currentTarget.open)}>
    <summary style={{cursor:'pointer',fontWeight:600}}>查找来源</summary>
    {open&&<Browser s={s}/>}
  </details>
}
