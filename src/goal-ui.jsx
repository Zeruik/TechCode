import {useEffect,useState} from 'react'
import {Target,Play,Pause,Check,FolderPlus,X,Folder,Shield,ChevronRight} from 'lucide-react'
import {Dialog,projectName,IconBtn} from './widgets.jsx'
import {tr,language} from './i18n.mjs'
import './goal.css'
const status={active:'推进中',review:'待验收',paused:'已暂停',done:'已验收'}
const time=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')
export function GoalBadge({turn,open}){
  const g=turn?.goal,[,tick]=useState(0)
  useEffect(()=>{
    if(turn?.status==='running'){const id=setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(id)}
  },[turn?.status])
  if(!status[g?.state])return null
  return <button className="goalBadge" onClick={open}>
    <Target size={15}/><b>{tr(status[g.state])}</b><span className="truncate">{g.text}</span>
    <small>{time(g.elapsed+(turn.start&&!turn.end?Date.now()-turn.start:0))}</small><ChevronRight size={14}/>
  </button>
}
export function GoalDialog({s,turn,locked,draft,start,close,act}){
  const g=turn?.goal,resume=g&&['paused','review','active'].includes(g.state)
  const [text,T]=useState(resume?g.text:draft),[limit,N]=useState(resume?g.limit:3)
  const state=async state=>{if(await act('goalState',{id:g.id,chat:s.chat,state}))close()}
  return <Dialog title="目标模式" styleName="goalDialog" close={close}>
    <div className="goalBody">
      <GoalBadge turn={turn}/>
      {status[g?.state]&&g.steps?.length>0&&<ol>{g.steps.map((step,i)=><li key={i}><small>{new Date(step.at).toLocaleTimeString(language())} · {tr(status[step.state])}</small><p>{step.evidence}</p></li>)}</ol>}
      <label>目标和验收条件<textarea autoFocus value={text} rows={4} maxLength={6000} disabled={locked} onChange={e=>T(e.target.value)}/></label>
      <label className="split">自动继续次数<input type="number" min="0" max="10" value={limit} disabled={locked} onChange={e=>N(Number(e.target.value))}/></label>
      {status[g?.state]&&<progress value={g.used} max={g.limit||1} aria-label="自动继续次数"/>}
      <p className="fine">在当前权限下继续，最多 10 次。工具调用另计，云端按用量收费。暂停保留已完成的操作。请核对证据后验收。</p>
    </div>
    <footer>
      {locked?g&&turn===s.current.turns.at(-1)&&<button className="btn" onClick={()=>act('stop',{id:s.chat})}><Pause size={15}/>暂停</button>:<>
        {status[g?.state]&&<button className="btn" onClick={()=>state('cancelled')}>结束目标</button>}
        {resume&&<button className="btn" onClick={()=>state('done')}><Check size={15}/>验收通过</button>}
        <button disabled={!text.trim()||!Number.isInteger(limit)||limit<0||limit>10} className="btn primary" onClick={()=>start({text,limit,previous:resume?g.id:undefined})}>
          <Play size={15}/>{resume?tr('继续'):tr('开始目标')}
        </button>
      </>}
    </footer>
  </Dialog>
}
export function FolderDialog({s,project,act,close}){
  const folders=s.folders?.[project]||[]
  return <Dialog title="项目设置" styleName="goalDialog" close={close}>
    <div className="goalBody">
      <h3>{projectName(s,project)}</h3>
      <b>主目录</b><code>{project}</code>
      <b>关联目录</b>
      {folders.map(f=><div className="linkedFolder" key={f}><Folder size={16}/><span>{f}</span>
        <IconBtn icon={X} label="移除" onClick={()=>act('folders',{project,remove:f})}/></div>)}
      <p className="fine"><Shield size={14}/> 主目录是默认工作位置。主 Agent 和子 Agent 可以读取已关联的普通文件；子 Agent 不会改写关联目录。主 Agent 默认逐次确认关联目录写入，完全访问中明确授权的情况除外。命令仍从主目录启动。</p>
    </div>
    <footer>
      {project===s.project&&<button className="btn" onClick={async()=>{if(await act('workspaceRoot',{project}))close()}}>更换主目录</button>}
      <button className="btn primary" disabled={folders.length>=8} onClick={()=>act('folders',{project})}><FolderPlus size={16}/>添加文件夹</button>
    </footer>
  </Dialog>
}
