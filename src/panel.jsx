import {useState,useEffect} from 'react'
import {I,IconBtn,CopyBtn,basename,projectName,call} from './widgets.jsx'
import {ArrowLeft, Plus, X, File, FileText,FileDiff, ChevronRight, Folder, FolderOpen, PanelRightClose,RefreshCw,Search} from 'lucide-react'
import {Changes} from './chat.jsx'
export function Panel({s,add,close,act,peek}){
  const [tab,T]=useState('files'),[folder,F]=useState(''),[file,V]=useState(''),[query,Q]=useState('')
  const [list,L]=useState(),[text,W]=useState(),[error,E]=useState(),[seed,refresh]=useState(0)
  const changes=(s.current?.turns||[]).flatMap(t=>t.items.filter(i=>i.patch&&i.done&&!i.failed)).reverse()
  useEffect(()=>{
    let on=true
    E('');L(null);W(null)
    const load=async()=>{
      try{
        const out=await call(file?'view':'list',{name:file||folder})
        if(on)(file?W:L)(out)
      }catch(e){if(on)E(e.message)}
    }
    load()
    return()=>{on=false}
  },[file,folder,seed,changes.length,s.current?.turns.at(-1)?.status])
  const visit=folder=>{F(folder);V('');Q('')}
  const items=list?.items.filter(f=>f.name.toLowerCase().includes(query.toLowerCase()))
  return <aside className="filepanel">
    <header><div className="seg mini">{[['files','文件'],['diff','改动']].map(([i,name])=>
      <button key={i} className={i===tab?'current':''} onClick={()=>T(i)}>{name}{i==='diff'&&changes.length>0?' '+changes.length:''}</button>)}</div>
      <IconBtn icon={PanelRightClose} label="收起项目面板" onClick={close}/></header>
    {tab==='diff'?<div className="filebody"><p className="fine">本对话通过文件工具完成的改动，按时间倒序排列。</p>
      {!changes.length&&<p className="empty">还没有文件改动</p>}
      {changes.map((x,i)=><details key={x.id} open={i===0}><summary><I icon={FileDiff}/><span className="truncate">{x.summary}</span><I icon={ChevronRight} className="expand"/></summary><Changes patch={x.patch}/></details>)}
    </div>:<>
      <div className="folderhead">
        {(file||folder)?<IconBtn icon={ArrowLeft} label="返回上级" onClick={()=>file?V(''):visit(folder.split('\\').slice(0,-1).join('\\'))}/>:<I icon={Folder}/>}
        <b className="truncate" title={file||folder||s.project}>{file||folder?basename(file||folder):projectName(s)}</b>
        {file&&text!=null&&<CopyBtn text={text} label="复制文件内容"/>}
        {file?<IconBtn icon={Plus} label="引用文件" onClick={()=>add([file])}/>:<IconBtn icon={FolderOpen} label="在资源管理器中打开项目" onClick={()=>act('explore')}/>}
        <IconBtn icon={RefreshCw} size={15} label="刷新文件" onClick={()=>refresh(seed+1)}/>
      </div>
      {!file&&list?.items?.length>5&&<div className="inputField filter"><I icon={Search} size={15}/><input placeholder="筛选当前文件夹" value={query} onChange={e=>Q(e.target.value)}/></div>}
      <div className="filebody">
        {error?<p className="fine">{error}</p>:file?text!=null&&<pre className="preview">{text||'（空文件）'}</pre>:list?<>
          {items.map(f=><div key={f.path} className="entry">
            <button onClick={()=>f.dir?visit(f.path):peek(f.path)||V(f.path)}><I icon={f.dir?Folder:FileText} size={16}/><span className="truncate">{f.name}</span></button>
            {!f.dir&&<IconBtn label={'引用 '+f.name} icon={Plus} size={15} onClick={()=>add([f.path])}/>}
          </div>)}
          {!items.length&&<p className="empty">{query?'没有匹配的文件':'这个文件夹还没有可显示的文件'}</p>}
          {list.more&&<p className="fine">仅显示前 300 项</p>}
        </>:null}
      </div>
    </>}
  </aside>
}
