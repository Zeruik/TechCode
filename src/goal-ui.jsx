import {useEffect,useState} from 'react'
import {Target,Infinity as InfinityIcon,Repeat,FileCheck2,Play,Pause,Check,FolderPlus,X,Folder,Shield,ChevronRight} from 'lucide-react'
import {Dialog,projectName,IconBtn} from './widgets.jsx'
import {tr,language} from './i18n.mjs'
import './goal.css'
import {styles as replyStyles} from './expression.mjs'
const status={active:'推进中',review:'待验收',paused:'已暂停',done:'已验收'}
const pauses={duplicate:'同一操作已有成功回执',checked:'只读核对结束，请确认下一步',budget:'本次自动继续次数已用完',denied:'操作未获授权',blocked:'需要补充条件',uncertain:'上一步结果待核对',stopped:'已手动暂停',restart:'重启后已暂停',stalled:'多次未取得新进展',changed:'成果文件已变更',incomplete:'未收到验收记录',error:'执行遇到问题'}
const time=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')
export function GoalBadge({turn,open}){
  const g=turn?.goal,[,tick]=useState(0)
  useEffect(()=>{
    if(g&&turn?.status==='running'){const id=setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(id)}
  },[!!g,turn?.status])
  if(!status[g?.state])return null
  const Mode=g.mode==='persistent'?InfinityIcon:Target
  const Tag=open?'button':'div',active=g.state==='active'&&turn.status==='running'
  return <Tag className={'goalBadge'+(active?' advancing':'')} onClick={open} title={g.text}>
    <Mode size={16}/><b>{tr(turn.status==='queued'?'排队中':status[g.state])}</b>
    <span className="truncate">{g.text}</span>
    <small>{time((g.elapsed||0)+(turn.start&&!turn.end?Date.now()-turn.start:0))}</small>{open&&<ChevronRight size={14}/>}
  </Tag>
}
export function GoalDialog({s,turn,locked,draft,start,close,act,preferred}){
  const g=turn?.goal,resume=g&&['paused','review','active'].includes(g.state)
  const [text,T]=useState(resume?g.text:draft),[limit,N]=useState(resume?(g.allowance??Math.min(10,g.limit)):3)
  const [mode,change]=useState(preferred||(resume?g.mode:null)||'bounded')
  const [sending,B]=useState(false)
  const verifyOnly=resume&&['denied','uncertain'].includes(g.reason)
  const persistent=mode==='persistent'
  const active=turn?.status==='running'||turn?.status==='queued'
  const state=async state=>{if(await act('goalState',{id:g.id,chat:s.chat,state}))close()}
  const send=async()=>{
    if(sending||locked)return
    B(true)
    try{await start({text:text.trim(),mode,limit:persistent?0:limit,previous:resume?g.id:undefined})}
    finally{B(false)}
  }
  const evidence=g?.steps?.at(-1)
  const changed=resume&&g.text!==text.trim()
  return <Dialog title="目标模式" styleName="goalDialog" close={close}>
    <div className="goalBody">
      {status[g?.state]&&<div className="goalRecord">
        <GoalBadge turn={turn}/>
        <div className="goalStats"><span>{tr(g.mode==='persistent'?'持续模式':'按次推进')}</span>
          <span>{tr('累计继续')} {g.used}</span>
          <span>{tr('进度记录')} {g.steps?.length||0}</span>
        </div>
        {g.state==='paused'&&g.reason&&<div className="goalReason" role="status"><Pause size={14}/>{tr(pauses[g.reason]||'已暂停')}</div>}
        {evidence&&<div className="goalLatest"><p>{evidence.evidence}</p><small>{new Date(evidence.at).toLocaleString(language())}</small></div>}
        {g.steps?.length>1&&<details><summary>{tr('历史进度')} · {g.steps.length-1}</summary>
          <ol>{g.steps.slice(0,-1).reverse().map((step,i)=><li key={i}><small>{new Date(step.at).toLocaleTimeString(language())} · {tr(status[step.state])}</small><p>{step.evidence}</p></li>)}</ol>
        </details>}
        {g.receipts?.length>0&&<details open><summary>{tr('文件回执')} · {g.receipts.length}</summary>
          <div className="goalReceipts">{g.receipts.map(r=><div key={r.file}>
            <FileCheck2 size={15}/><span title={r.file} className="truncate">{r.file}</span><small>{r.bytes} B</small><code title={'SHA-256 '+r.sha256}>{r.sha256.slice(0,10)}</code>
          </div>)}</div>
          <small>验收时会再次核对这些文件。内容和排版请自行审阅。</small>
        </details>}
        {g.receiptOverflow&&<small>仅显示最近的 128 份文件回执。</small>}
        {turn.error&&g.state==='paused'&&<p className="fine">{turn.error}</p>}
      </div>}
      {!locked&&<>
        <label>目标和验收条件<textarea autoFocus value={text} rows={resume?3:4} maxLength={6000} onChange={e=>T(e.target.value)}/></label>
        {verifyOnly?<p className="goalReason">下一轮只读核对，不能写文件、执行命令或操作窗口。核对后由你决定是否继续。</p>:<>
        <div className="goalModes">
          <button type="button" aria-pressed={!persistent} onClick={()=>change('bounded')}><Repeat size={16}/>按次推进</button>
          <button type="button" aria-pressed={persistent} onClick={()=>change('persistent')}><InfinityIcon size={18}/>持续模式</button>
        </div>
        {!persistent&&<label className="split">{resume?'本次新增次数':'自动继续次数'}<input type="number" min="0" max="10" value={limit} onChange={e=>N(e.target.value===''?'':Number(e.target.value))}/></label>}
        <p className="fine">{persistent?'不设固定轮数。遇到阻碍、反复无进展或提交验收时暂停。可随时停止，退出后需手动继续。':'自动继续 0 到 10 次，工具调用另计。暂停会保留已有成果。'}</p>
        </>}
        <p className="fine goalPolicy"><Shield size={14}/>沿用当前权限。使用云模型可能持续产生费用。</p>
      </>}
    </div>
    <footer>
      {locked?active&&turn?.id===s.current?.turns.at(-1)?.id&&<button className="btn" onClick={()=>act('stop',{id:s.chat})}><Pause size={15}/>暂停</button>:<>
        {status[g?.state]&&<button className="btn endGoal" disabled={sending} onClick={()=>state('cancelled')}>结束目标</button>}
        {resume&&g.state==='review'&&<button className="btn" disabled={sending||changed} onClick={()=>state('done')}><Check size={15}/>验收通过</button>}
        <button disabled={sending||!text.trim()||text.length>6000||!persistent&&(!Number.isInteger(limit)||limit<0||limit>10)} className="btn primary" onClick={send}>
          <Play size={15}/>{verifyOnly?tr('只读核对'):resume?tr('继续'):tr('开始目标')}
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
      {s.projects?.includes(project)&&<>
        <b>{tr('表达方式')}</b>
        {s.plainLanguage!==false?<div className="seg" style={{display:'flex',flexWrap:'wrap'}} role="group" aria-label={tr('表达方式')}>
          {Object.entries(replyStyles).map(([style,label])=>{
            const active=(s.replyStyles?.[project]||'brief')===style
            return <button type="button" key={style} aria-pressed={active} className={active?'current':''}
              onClick={()=>act('expression',{project,style})}>{tr(label)}</button>
          })}
        </div>:<p className="fine">{tr('请先在设置中开启「说人话」。')}</p>}
      </>}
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
