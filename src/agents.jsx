import {useState,useRef,useLayoutEffect} from 'react'
import {Users,ArrowLeft,X,ChevronRight,Maximize2,Minimize2,Settings2,Square,ShieldCheck} from 'lucide-react'
import {IconBtn,I,CopyBtn} from './widgets.jsx'
import {activeAgent,roundItems} from './agent-history.mjs'
import {portrait,agentStatus} from './team.mjs'
import {effortLabels,displayModel,toolName,providers} from './providers.mjs'
import {language,tr} from './i18n.mjs'
import {Tool,Duration,Markdown} from './chat.jsx'
import './agents.css'

const when=t=>t?new Date(t).toLocaleString(language(),{dateStyle:'short',timeStyle:'medium'}):''
function Avatar({worker:w}){
  return <span className="personIcon"><img src={portrait(w.avatar)}/><i className={w.status}/></span>
}
function progress({worker,turn}){
  if(worker.status!=='running')return tr(agentStatus[worker.status])
  const x=turn.items.findLast(i=>i.round===worker.round&&i.kind==='tool'&&!i.done&&!i.end)
  if(x)return tr(toolName(x.tool))+' · '+x.summary
  return worker.steps?tr('模型调用')+' '+worker.steps:tr('执行中')
}
function AgentList({rows,select,selectedTurn}){
  const groups=[[tr('活跃'),rows.active],[tr('历史'),rows.history]]
  return <div className="agentsScroll"><div className="agentsWidth">
    {selectedTurn&&<button className="btn allAgents" onClick={()=>select(null)}>显示全部</button>}
    {groups.map(([label,list])=>{
      const filtered=selectedTurn?list.filter(r=>r.rounds.some(x=>x.turn.id===selectedTurn)):list
      return !!filtered.length&&<section key={label}>
        <h4>{label} · {filtered.length}</h4>
        {filtered.map(row=>{
          const w=row.latest,turn=row.latestTurn
          return <button className="agentLink" key={row.key} onClick={()=>select(row.key,selectedTurn)} title={w.task}>
            <Avatar worker={{...w,avatar:row.avatar}}/>
            <span className="agentCaption">
              <span className="split"><b className="truncate">{row.name}</b><Duration start={row.start||w.start} end={row.active?undefined:w.end} live={row.active}/></span>
              <span className="truncate">{w.task}</span>
              <small className="truncate">{progress({worker:w,turn})}{row.roundCount>1&&' · '+row.roundCount+' '+tr('轮')}{!row.active&&' · '+when(w.end||turn.end)}</small>
            </span>
            <I icon={ChevronRight} size={14}/>
          </button>
        })}
      </section>
    })}
  </div></div>
}
function Assignment({turn,worker:w,round:r}){
  const items=roundItems(turn,w,r)
  return <article className="assignment">
    <div className="assignmentTime">{when(r.start)}</div>
    <div className="assignmentTask">
      <div className="split"><small>{turn.lead?.name||tr('主 Agent')} → {w.name}</small><CopyBtn text={r.task}/></div>
      <p>{r.task}</p>
      {r.files?.length>0&&<details><summary>{tr('可修改的文件')} · {r.files.length}</summary><pre>{r.files.join('\n')}</pre></details>}
    </div>
    <div className="agentMeta"><b>{agentStatus[r.status]}</b><Duration start={r.start} end={r.end} live={activeAgent(r)}/>
      {r.steps>0&&<small>模型调用 · {r.steps}</small>}
    </div>
    {items.map((item,i)=>item.kind==='tool'?<Tool item={item} running={activeAgent(r)} child key={i}/>:
      <Markdown value={item.content} key={i}/>)}
    {r.truncated&&<p className="fine">记录过长，部分文本已省略。</p>}
    {r.result&&<CopyBtn label="复制回复" text={items.at(-1)?.content||r.result}/>}
  </article>
}
function AgentDetail({row,back,s,act,review}){
  const w=row.latest
  const target=useRef(),follow=useRef(true)
  useLayoutEffect(()=>{
    if(follow.current&&target.current)target.current.scrollTop=target.current.scrollHeight
  },[w])
  return <>
    <header className="agentTitle">
      <IconBtn icon={ArrowLeft} label="返回列表" onClick={back}/>
      <Avatar worker={{...w,avatar:row.avatar}}/>
      <div className="agentCaption"><b className="truncate">{row.name}</b>
        <small>{providers[w.provider||s.current.provider]?.brand} · {displayModel(w.model)} · {effortLabels[w.effort]||w.effort}</small>
      </div>
      {row.active&&<IconBtn icon={Square} size={15} label="停止此子 Agent" title="仅停止此子 Agent，其他助手继续执行" onClick={()=>act('stopWorker',{chat:s.chat,round:w.round})}/>}
    </header>
    <div className="agentsScroll" ref={target} onScroll={()=>{
      const n=target.current
      follow.current=n.scrollHeight-n.scrollTop-n.clientHeight<50
    }}><div className="agentsWidth">
      {row.rounds.map(({turn,worker,round},i)=><Assignment key={round.round||i} worker={worker} round={round} turn={turn}/>)}
    </div></div>
    <footer className="agentFooter">{w.status==='approval'?
      <button className="btn" onClick={review}><I icon={ShieldCheck} size={14}/>返回主对话确认</button>:
      <><span className="truncate">{progress({worker:w,turn:row.latestTurn})}</span><span>只读记录</span></>}</footer>
  </>
}
export function Agents({rows,selection,select,s,act,settings,close}){
  const [expanded,E]=useState(false)
  const {key,turn}=selection?.chat===s.chat?selection:{}
  const row=key&&[...rows.active,...rows.history].find(r=>r.key===key)
  return <section className={'agentsPane '+(expanded?'wideAgents':'')} aria-label="子 Agent">
    <header className="agentTitle">
      <I icon={Users} size={16}/><b>子 Agent</b>
      <small className="truncate">{tr('活跃')} {rows.active.length} / {rows.total}</small><span className="spacer"/>
      <IconBtn icon={Settings2} label="协作设置" onClick={settings}/>
      <IconBtn icon={expanded?Minimize2:Maximize2} label={expanded?'缩小':'展开'} onClick={()=>E(!expanded)}/>
      <IconBtn icon={X} label="关闭" onClick={close}/>
    </header>
    {row?<AgentDetail key={row.key} row={row} back={()=>select(null,turn)} s={s} act={act} review={close}/>:
      rows.total?<AgentList rows={rows} select={select} selectedTurn={turn}/>:
      <div className="agentsEmpty"><I icon={Users} size={27}/><b>本对话还没有子 Agent</b>
        <p className="fine">开启协作后，主 Agent 可自行分工并汇总结果。只有主 Agent 能向你提问。</p>
        <button className="btn" onClick={settings}>协作设置</button>
      </div>}
  </section>
}
