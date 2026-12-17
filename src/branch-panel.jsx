import {useEffect,useState} from 'react'
import {createPortal} from 'react-dom'
import {Dialog,IconBtn,call} from './widgets.jsx'
import {GitMerge} from 'lucide-react'
import {tr} from './i18n.mjs'
import './branch-panel.css'

function Compare({chat,t,close,notify}){
  const [targets,show]=useState(null),[id,pick]=useState(''),[source,select]=useState('prompt')
  const [text,input]=useState((t.prompt||'').slice(0,500)),[replace,choose]=useState(''),[preview,update]=useState(null)
  const [busy,setBusy]=useState(false),[error,warn]=useState('')
  const [saved,collect]=useState([])
  const picks=text.trim()?[...saved,{part:source,text:text.trim()}]:saved
  const args={chat,turn:t.id,target:id,...picks[0],extra:picks.slice(1),mode:replace?'replace':'add',replace}
  useEffect(()=>{
    let alive=true
    call('decision',{chat,turn:t.id,action:'targets'}).then(list=>{
      if(alive){show(list);pick(list[0]?.id||'')}
    },e=>{if(alive)warn(e.message)})
    return()=>{alive=false}
  },[chat,t.id])
  useEffect(()=>{
    const escape=e=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();if(!busy)close()}}
    window.addEventListener('keydown',escape,true)
    return()=>window.removeEventListener('keydown',escape,true)
  },[busy,close])
  const target=targets?.find(r=>r.id===id)
  const ask=async()=>{
    if(busy)return
    warn('');setBusy(true)
    try{
      if(!preview)update(await call('decision',{...args,action:'preview'}))
      else{
        await call('decision',{...args,action:'commit',receipt:preview.receipt})
        notify(tr('已带回引用')+' · '+target.title)
        close()
      }
    }catch(e){warn(e.message);update(null)}
    finally{setBusy(false)}
  }
  const reply=t.items.filter(i=>i.kind==='text'&&!i.worker).map(i=>i.content).join('\n')
  return createPortal(<Dialog title={tr('带回决定')} close={()=>!busy&&close()} styleName="decisionCheck">
    {!!targets&&!targets.length&&<p>没有可用的共同起点。请检查来源是否仍在原项目并允许引用。</p>}
    {target&&<><p className="muted">只在目标对话中引用这段原文。来源撤回后失效，不重放操作或修改文件。</p>
      <label>目标对话<select className="inputField" disabled={busy||!!preview} value={id} onChange={e=>{pick(e.target.value);choose('')}}>
        {targets.map(r=><option value={r.id} key={r.id}>{r.title} · {r.id.slice(0,6)}</option>)}
      </select></label>
      {!preview?<><label>摘取内容<select className="inputField" disabled={busy} value={source} onChange={e=>{
        const v=e.target.value;select(v);input((v==='prompt'?t.prompt:reply).slice(0,500))
      }}><option value="prompt">我的消息</option>{reply&&<option value="reply">助手回复</option>}</select></label>
      {!!saved.length&&<div className="decisionQuotes">{saved.map((p,i)=><div key={i}>
        <span>{p.part==='reply'?tr('助手回复'):tr('我的消息')}</span><span>{p.text}</span>
        <button disabled={busy} onClick={()=>collect(old=>old.filter((_,k)=>k!==i))}>{tr('移除')}</button>
      </div>)}</div>}
      <textarea rows={4} className="inputField" maxLength={500} disabled={busy} value={text} aria-label={tr('引用原文')} onChange={e=>input(e.target.value)}/>
      <div className="decisionCount"><span>{picks.map(p=>p.text).join('\n').length} / 1500</span>
        {!replace&&saved.length<3&&<button disabled={busy||!text.trim()} onClick={()=>{
           collect(picks);input('');warn('')
        }}>{tr('再摘一段')}</button>}
      </div>
      {!!target.refs.length&&<label>已有引用<select className="inputField" disabled={busy||!!saved.length} value={replace} onChange={e=>choose(e.target.value)}>
        <option value="">各自保留</option>
        {target.refs.map(r=><option key={r.id} value={r.id}>{tr('替换')} · {r.excerpt.slice(0,48)} · {r.id.slice(0,6)}</option>)}
      </select></label>}</>:<>
      <div className="decisionView">
        <strong>共同起点</strong><p className="origin">{preview.anchor}</p>
        <strong>目标当前内容</strong><p className="current">{preview.current}</p>
        {preview.before.filter(a=>!a.expired).map(a=><p key={a.id} className={replace===a.id?'removed':'kept'}>{replace===a.id?'− ':'= '}{a.excerpt}</p>)}
        <strong>新引用</strong>{preview.selection.map((p,i)=><p key={i} className="excerpt">
          <small>{p.part==='prompt'?tr('我的消息'):tr('助手回复')}</small>{'\n'}+ {p.text}
        </p>)}
      </div></>}
    </>}
    {error&&<p role="alert" className="notice bad">{error}</p>}
    <footer><button className="btn" disabled={busy} onClick={close}>取消</button>
      {preview&&<button className="btn" disabled={busy} onClick={()=>update(null)}>返回修改</button>}
      {target&&<button className="btn primary" disabled={busy||!picks.length} onClick={ask}>{preview?tr('确认引用'):tr('对照预览')}</button>}
    </footer>
  </Dialog>,document.body)
}

export function BringBack({chat,t,notify}){
  const [open,toggle]=useState(false)
  return <><IconBtn icon={GitMerge} size={15} label="带回决定" onClick={()=>toggle(true)}/>
    {open&&<Compare chat={chat} t={t} close={()=>toggle(false)} notify={notify}/>}</>
}

export function DecisionList({current,notify}){
  const [confirm,ask]=useState('')
  if(!current.citations?.length)return null
  return <details className="branchOrigin citations"><summary>已确认引用 · {current.citations.length}</summary>
    {current.citations.map(c=><div key={c.id}>
      <p>{c.expired?tr('来源已不可用'):c.excerpt}</p>
      {c.source&&<small>{c.source.slice(0,6)} / {c.turn.slice(0,6)}</small>}
      {confirm===c.id?<><button onClick={()=>ask('')}>取消</button>
        <button onClick={async()=>{try{await call('decision',{action:'remove',chat:current.id,id:c.id});ask('')}catch(e){notify(e.message)}}}>确认移除引用</button>
      </>:<button onClick={()=>ask(c.id)}>移除引用</button>}
    </div>)}
  </details>
}
