import {useState,useEffect,useRef} from 'react'
import {scope} from './companion-state.mjs'
import {Dialog,I,IconBtn,Logo,projectName,call,CopyBtn} from './widgets.jsx'
import {BookOpen,Boxes,Plug,FolderOpen,FolderPlus,Search,RefreshCw, Plus,Check,ChevronRight,ArrowLeft, X, ListChecks, CircleStop,LoaderCircle, ShieldCheck, Clock} from 'lucide-react'
import {providers,effortFor,displayModel} from './providers.mjs'
import {portrait,agentStatus} from './team.mjs'
import {tr} from './i18n.mjs'
import {groupedModels} from './official-models.mjs'
import {catalogLabel} from './catalog-view.jsx'
export const jobName={approval:'待确认',queued:'排队中',running:'运行中',stopping:'停止中'}
export function Parallel({s,act}){
  return <div className="split maxJobs">
    <span>全局并发上限 <small>· {tr('主、子 Agent 在用')} {s.used}</small></span>
    <select aria-label="并发上限" value={s.parallel} onChange={e=>act('parallel',{value:+e.target.value})}>
      {Array.from({length:100},(_,i)=>i+1).map(n=><option key={n} value={n}>{n}</option>)}
    </select>
  </div>
}
export function Queue({s,act,close}){
  const rows=s.pool.slice().sort((a,b)=>Number(b.status==='approval')-Number(a.status==='approval'))
  return <Dialog title="任务队列" close={close} styleName="queue">
    <p className="intro">不同项目可以并行。同一项目或嵌套目录里，只有只读任务能同时执行。</p>
    <div className="box"><Parallel s={s} act={act}/></div>
    <div className="extList">
      {rows.map(j=><section key={j.id}><div className="jobRow">
        <button onClick={()=>{act('open',{id:j.id});close()}}>
          <I icon={j.status==='approval'?ShieldCheck:j.status==='queued'?Clock:LoaderCircle} className={j.status==='approval'?'warm':j.status==='running'?'spin':''}/>
          <span><b translate="no" className="truncate">{j.title}</b><small className="truncate" title={j.project}>{projectName(s,j.project)} · {displayModel(j.model)} · {tr(j.reason||jobName[j.status])}{j.waiting?' · '+tr('后续消息')+' '+j.waiting:''}</small></span>
        </button>
        <IconBtn label={j.status==='queued'?'取消排队':'停止此任务'} icon={CircleStop} onClick={()=>act('stop',{id:j.id})}/>
      </div>{j.workers.map(c=><div className="workerRow" key={c.name}>
        <img src={portrait(c.avatar)}/><b translate="no">{c.name}</b><span className="truncate muted">{displayModel(c.model)}</span><span className="spacer"/>{tr(agentStatus[c.status])}
        {['queued','running','approval'].includes(c.status)&&<IconBtn icon={CircleStop} label={tr('停止')+' '+c.name} onClick={()=>act('stopWorker',{chat:j.id,round:c.round})}/>}
      </div>)}</section>)}
      {!rows.length&&<p className="empty">当前没有运行中或排队的任务</p>}
    </div>
    <div className="actionrow"><span className="minor">降低上限不会打断已运行的任务。</span>
      <button className="btn primary" onClick={()=>{close();act('new')}}><I icon={Plus} size={15}/>新对话</button></div>
  </Dialog>
}
import {localStamp} from './local-profile.mjs'
const kinds={skill:'技能',plugin:'插件包',mcp:'MCP 服务'}
const icons={skill:BookOpen,plugin:Boxes,mcp:Plug}
export function Extensions({s,close,act,notify,chosen,onChange,go,initial=''}){
  const [list,L]=useState([]),[busy,B]=useState(false),[query,Q]=useState(initial),[tab,T]=useState('skill')
  const [filter,H]=useState(null),[row,V]=useState(null),[body,D]=useState(''),[manage,A]=useState(false)
  const [checking,K]=useState(''),[result,R]=useState(null)
  const [draft,U]=useState(null),ref=useRef(),rev=useRef(0),flagSeq=useRef(0)
  ref.current={list,row}
  const context={project:s.project,provider:s.provider,relay:s.relay,model:s.models[s.provider],localStamp:s.provider==='local'?localStamp(s):undefined}
  const scan=async()=>{
    const n=++rev.current;B(true)
    try{const rows=await call('scan');if(n===rev.current){L(rows);V(null);H(null);U(null)}}catch(e){notify(e.message)}finally{B(false)}
  }
  async function flags(){
    const n=rev.current,rows=ref.current.list.map(({id,children,reason,kind,builtin,name})=>({id,children,kind,reason,builtin,name}))
    if(!rows.length)return
    const seq=++flagSeq.current
    const status=await call('extFlags',{rows}).catch(()=>({}))
    if(n!==rev.current||seq!==flagSeq.current)return
    const update=x=>x?{...x,...status[x.id]}:null
    L(v=>v.map(update));V(update)
  }
  useEffect(()=>{scan()},[s.project,s.provider,context.model,context.relay,context.localStamp,s.extraRoots.join('|')])
  useEffect(()=>{
    R(null)
    const off=window.desktop.listen(e=>{if(e.type==='extCheck')flags()})
    return ()=>{off();rev.current++}
  },[s.project,s.provider,context.model,context.relay,context.localStamp])
  async function review(e,copy=false){
    if(e.checking)return
    const n=rev.current;R(null)
    try{
      const v=await call('reviewExt',{...context,id:e.id,draft:copy})
      if(n!==rev.current)return
      if(copy){U({id:e.id,name:'skill-'+e.id.slice(0,8),description:e.description||e.name,body:v.body});return}
      R({...v,name:e.name})
    }catch(err){if(n===rev.current)R({name:e.name,message:err.message,ok:false})}
    finally{if(n===rev.current)flags()}
  }
  async function setting(row,kind,value){
    const saved=await act('skillSetting',{id:row.id,scope:scope(s),kind,value,...(kind==='copy'?draft:{})})
    if(!saved)return
    if(kind==='copy'){U(null);Q(draft.name);await scan();return}
    await flags()
    if(kind==='enable'&&value&&s.autoExtReview&&!row.builtin&&!row.reviewed&&!row.trusted&&!row.checking)review(row)
  }
  async function importFolder(check){
    if(!check)return act('addRoot',context)
    K(tr('本地插件'));R(null)
    try{
      if(await act('addRoot',{...context,review:true})){
        await scan()
        R({ok:true,name:tr('已关联目录'),message:tr('当前可加载项未见明显风险')})
      }
    }finally{K('')}
  }
  const items=list.filter(r=>(filter?filter.children.includes(r.id):r.kind===tab)&&(!query||[r.name,r.description,r.source,r.file].join(' ').toLowerCase().includes(query.toLowerCase())))
  async function preview(e){
    if(e.kind==='plugin'&&e.count){H(e);Q('');return}
    try{D(await call('extDetail',{id:e.id}));V(e)}catch(err){notify(err.message)}
  }
  const has=e=>chosen.some(r=>r.id===e.id)
  async function toggle(e){
    if(has(e))onChange(v=>v.filter(r=>r.id!==e.id))
    else if(s.mode==='read'&&e.kind==='mcp')notify('请切换到逐项确认后再添加插件。')
    else if(chosen.length>=6)notify('每轮最多引用 6 个扩展。')
    else{
      onChange(v=>v.length>=6||v.some(r=>r.id===e.id)?v:[...v,{kind:e.kind,id:e.id,name:e.name}])
      if(s.autoExtReview&&!e.builtin&&!e.reviewed&&!e.trusted&&!e.checking)review(e)
    }
  }
  const pending=list.filter(x=>x.kind!=='plugin'&&x.checking).length
  const label=e=>tr(e.checking?jobName[e.checking]:e.trusted?'跳过 AI 审核':e.risk|| (e.reviewed?'已审核':''))
  return <Dialog title="插件与技能" close={close} styleName="extensions">
    <div className="split" style={{flexWrap:'wrap'}}>
      <label><input type="checkbox" checked={!!s.autoExtReview} disabled={!!checking} onChange={e=>act('reviewAuto',{value:e.target.checked})}/> 引用或添加目录前自动审核</label>
      <button className="link" disabled={!!checking} onClick={()=>importFolder(true)}><I icon={FolderPlus} size={15}/>审核并接入本地插件</button>
    </div>
    <p className="fine">{displayModel(context.model)} · {tr(s.provider==='local'?'本机接口':'云端按用量计费')}<br/>点盾牌可手动审核。模型会收到技能正文和 MCP 启动方式摘要。审核不检查程序、依赖或附属文件，也不会授予执行权限。结果仅对本次运行的当前项目和模型有效。</p>
    {(checking||pending>0)?<div className="split" role="status"><span className="truncate"><I icon={LoaderCircle} size={14} className="spin"/> 正在审核 · {checking||pending}</span><button className="link" onClick={()=>act('cancelReview')}>取消审核</button></div>
      :result&&<p className={'wrap '+(result.ok?'':'warm')} role="status">{result.name} · {tr(result.message)}</p>}
    {row?<div className="extDetail">
      <div className="split"><button className="link" onClick={()=>V(null)}><I icon={ArrowLeft}/>返回列表</button>
        <span className="tiny">{row.source}</span></div>
      <h3 translate="no">{row.name}</h3>
      <div className="inputField"><code className="truncate" title={row.file}>{row.file}</code><CopyBtn text={row.file}/>{!row.builtin&&<IconBtn icon={FolderOpen} label="定位文件" onClick={()=>act('extDetail',{id:row.id,folder:true})}/>}</div>
      <div className="skillReviewBody">
      <pre className="preview" translate="no">{body}</pre>
      {!row.reason&&row.kind!=='plugin'&&<div className="skillControls">
        {row.kind==='skill'&&<label><input type="checkbox" checked={!!row.enabled} onChange={e=>setting(row,'enable',e.target.checked)}/>所有对话可按需调用</label>}
        <label><input type="checkbox" checked={!!row.trusted} onChange={e=>setting(row,'trust',e.target.checked)}/>跳过 AI 审核</label>
        {row.risk&&<strong className="warm">{tr(row.risk)}</strong>}
        <p className="fine">跳过审核限当前项目、模型和版本。启用按需调用后，主模型可以读取技能全文。两者都不授权运行命令或插件。</p>
        {row.kind==='skill'&&<button className="link" disabled={!!row.checking} onClick={()=>review(row,true)}>请 AI 起草低风险副本</button>}
      </div>}
      {draft?.id===row.id&&<div className="skillControls">
        <input placeholder="技能名称" value={draft.name} onChange={e=>U({...draft,name:e.target.value})}/>
        <input placeholder="描述" value={draft.description} onChange={e=>U({...draft,description:e.target.value})}/>
        <textarea value={draft.body} onChange={e=>U({...draft,body:e.target.value})}/>
        <p className="fine">请核对风险。副本不会覆盖原件或自动启用。</p>
        <button className="btn" onClick={()=>setting(row,'copy')}>保存副本</button>
      </div>}
      </div>
      {row.reason&&<p className="fine">{row.reason}</p>}
      <div className="actionrow"><button className="btn" onClick={()=>V(null)}>返回</button>{!row.reason&&<>
        <button className="btn" disabled={!!row.checking} onClick={()=>review(row)}><I icon={ShieldCheck} size={15}/>{row.reviewed?'重新审核':'AI 审核'}</button>
        <button className="btn primary" onClick={()=>{toggle(row);V(null)}}>{has(row)?'取消引用':'本轮引用'}</button></>}</div>
    </div>:manage?<div className="extDetail">
      <button className="link" onClick={()=>A(false)}><I icon={ArrowLeft}/>返回列表</button>
      <div className="fieldTitle">自动检索</div>
      <div className="box"><p>自动发现其他编程工具的技能、插件和 MCP 配置。也可添加已有目录。请只引用可信来源。</p>
      <hr/><p>{tr('本机技能')} · <code className="wrap">{s.skillRoot}\{tr('技能名称')}\SKILL.md</code></p>
      <button className="link" onClick={()=>act('skillFolder')}><I icon={FolderOpen} size={15}/>打开个人技能目录</button></div>
      <div className="fieldTitle">自定义目录 <button className="link" disabled={!!checking} onClick={()=>importFolder(s.autoExtReview)}><I icon={FolderPlus} size={15}/>添加目录</button></div>
      {s.extraRoots.map(root=><div className="split" key={root}><code className="truncate" title={root}>{root}</code>
        <IconBtn label="仅移除目录关联" icon={X} onClick={()=>act('dropRoot',{root})}/></div>)}
    </div>:<>
      <div className="tabsLine" style={{flexWrap:'wrap'}}>
        {filter?<button className="link truncate" onClick={()=>{H(null);Q('')}}><I icon={ArrowLeft} size={15}/>{filter.link}</button>:
          <div className="seg mini">{Object.keys(kinds).map(k=><button key={k} className={tab===k?'current':''} onClick={()=>{T(k);Q('')}}>{tr(kinds[k])} {list.filter(r=>r.kind===k).length}</button>)}</div>}
        <div className="spacer"/>
        <button className="link" onClick={()=>A(true)}><I icon={FolderOpen} size={15}/>目录</button>
        <IconBtn icon={RefreshCw} disabled={busy} label="重新检索" onClick={scan}/>
      </div>
      <div className="inputField"><I icon={Search} size={16}/><input autoFocus placeholder="按名称、描述或路径搜索" value={query} onChange={e=>Q(e.target.value)}/></div>
      <div className="extList" key={tab+filter}>
        {items.map(e=><div className="extRow" key={e.id}>
          <button className="extLabel" onClick={()=>preview(e)} title={e.file}>
            <I icon={icons[e.kind]} size={18}/>
            <span><b translate="no" className="truncate">{e.name}</b><small className={'truncate '+(e.risk?'warm':'')}>{[label(e),e.enabled&&tr('按需调用'),e.source,e.version,tr(e.reason||'')].filter(Boolean).join(' · ')}</small></span>
          </button>
          {!e.reason&&(e.checking?<IconBtn label={tr('取消审核')+' '+e.name} icon={CircleStop} onClick={()=>act('cancelReview',{id:e.children?.find(id=>list.find(r=>r.id===id)?.checking)||e.id})}/>:
            <IconBtn label={tr(e.reviewed?'重新审核':'AI 审核')+' '+e.name} icon={ShieldCheck} onClick={()=>review(e)}/>)}
          {e.kind==='plugin'||e.reason?<button className="link" onClick={()=>preview(e)}>{e.count?e.count+' '+tr('项'):tr('详情')}<I icon={ChevronRight} size={14}/></button>:
            <IconBtn label={tr(has(e)?'取消引用':'引用')+' '+e.name} icon={has(e)?Check:Plus} className={has(e)?'warm':''} onClick={()=>toggle(e)}/>}
        </div>)}
        {!items.length&&<p className="empty">{busy?'正在检索…':'没有匹配项，可添加目录或重新检索'}</p>}
      </div>
      <p className="fine">{tab==='skill'?'选中的 SKILL.md 会进入对话上下文，云端模型能看到该文档。项目外的关联文件需单独批准。':'只接入通用技能和无需额外凭据的本机 MCP 服务。专用工具、登录和脚本钩子不会自动移植。'}</p>
      <div className="actionrow" style={{flexWrap:'wrap'}}><button className="link" disabled={!!checking} onClick={()=>go({type:'workshop'})}><I icon={BookOpen} size={15}/>技能工坊</button>
        {chosen.length>0&&<button className="btn" onClick={()=>onChange([])}>清空选择</button>}
        <button className="btn primary" onClick={close}>{chosen.length?tr('已选')+' '+chosen.length+' '+tr('项')+' · '+tr('完成'):tr('完成')}</button></div>
    </>}
  </Dialog>
}
export function ModelList({s,id,choose,back}){
  const [query,Q]=useState('')
  const p=providers[id],current=s.models[id],raw=s.catalog[id]?.items||[]
  const list=raw.length?raw:p.models.map(id=>({id}))
  const groups=groupedModels(s,id,list.filter(m=>(m.id+(m.name||'')).toLowerCase().includes(query.toLowerCase())))
  return <>
    <div className="popTitle"><button onClick={back}><I icon={ArrowLeft} size={15}/>{p.title} · {raw.length?'账户模型':'预设模型'}</button></div>
    {list.length>6&&<div className="inputField filter"><input placeholder="按名称筛选" value={query} onChange={e=>Q(e.target.value)}/></div>}
    {!list.length&&<button className="popOption" onClick={()=>choose(id,'')}>模型连接</button>}
    <div className="modelItems">{groups.map(g=><div key={g.section}>
      {g.section&&<div className="catalogSection">{catalogLabel(g.section)}</div>}
      {g.items.map(meta=><button className="modelItem" onClick={()=>choose(id,meta.id)} key={meta.id} title={meta.id}>
      <span><b className="truncate">{displayModel(meta.id,meta)}</b><small className="truncate">{meta.id}</small></span>
      {s.provider===id&&current===meta.id&&<I icon={Check} size={15}/>}
    </button>)}</div>)}</div>
  </>
}
