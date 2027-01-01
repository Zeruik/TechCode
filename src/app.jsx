import {Fragment} from 'react'
import {slideRequest} from './slide-request.mjs'
import {presentedTurn} from './run-projection.mjs'
import {DraftLink} from './desktop-drafts.jsx'
import {composerBlocks} from './install-gate.mjs'
import {activateLogic,logic} from './logic-runtime.mjs'
import {useEffect,useState,useRef,useLayoutEffect,useReducer,useMemo} from 'react'
import {composerKey,composerSlots,composerFields,blankComposer,recallMessage,fitsQueuedDraft} from './composer-slot.mjs'
import {useWallpaper} from './wallpapers.jsx'
import {Commands} from './commands.jsx'
import {newShell,terminalPool,TerminalPane} from './tty.jsx'
import {ExitDialog} from './exit-dialog.jsx'
import {WorkRequest} from './work-request.jsx'
import {ShieldHalf, Smartphone, Target as GoalIcon} from 'lucide-react'
import {GoalBadge,GoalDialog,FolderDialog} from './goal-ui.jsx'
import {createRoot} from 'react-dom/client'
import {scrollTitle} from './personal.jsx'
import './personal.css'
import {nextPrompt} from './suggestions.mjs'
import {PanelLeft,PanelRight,PanelLeftClose,SquarePen,Search,Settings,Plus,Folder,FolderOpen,FolderPlus,MoreHorizontal,
  ChevronRight,ChevronDown,Check,X,ArrowUp,ShieldCheck,BookOpen,Paperclip,FileText,FileCode2,Monitor,Cloud,Pin,PinOff,
  Unplug,Pencil,Trash2,SlidersHorizontal,Shield,CodeXml,ScanSearch,Blocks,Layers3,ArrowUpRight,Clock,MessageCircle,LoaderCircle,
  Terminal,Sun,Moon,FolderMinus,Command,RefreshCw,Square,CornerDownLeft,Minus} from 'lucide-react'
import {Puzzle,ListChecks,Brain,Hourglass,PawPrint,Globe,Users,CalendarClock,ChartColumn,ListPlus,CornerUpRight,CircleGauge} from 'lucide-react'
import {scope,reconcileWindowState} from './companion-state.mjs'
import {providers,modes,displayModel,effortFor,effortLabels} from './providers.mjs'
import {EffortSlider} from './effort.jsx'
import {Queue,Extensions,ModelList,jobName} from './workspace.jsx'
import {I,Pop,Logo,IconBtn,Dialog,call,dots,basename,projectName} from './widgets.jsx'
import {Connections,status} from './settings.jsx'
import {Studio,Timetable,capacity} from './studio.jsx'
import {policyFor,teamFor,portrait,leadFor} from './team.mjs'
import {VoiceRoom} from './voice-room.jsx'
import {PhoneCall} from 'lucide-react'
import {DraftMic,DictationStatus} from './voice-ui.jsx'
import {useMedia,MediaTags,MediaPreview,AddMenu,ClipPane} from './media.jsx'
import {clipName} from './attachments.mjs'
import {visionFor} from './providers.mjs'
import {HistoryView} from './history-view.jsx'
import {Chat,Approval} from './chat.jsx'
import {Agents} from './agents.jsx'
import {agentRows} from './agent-history.mjs'
import {Panel} from './panel.jsx'
import {Documents,previewable} from './documents.jsx'
import {Workshop} from './workshop.jsx'
import {suggestSkills} from './recommend.mjs'
import {tr,setLocale} from './i18n.mjs'
import {Group,Share,Learn} from './learn.jsx'
import {WhatsNew} from './whats-new.jsx'
import {needsHighlights} from './release-info.mjs'
import {Help,Upgrade} from './help.jsx'
import {repairLabels} from './repair-options.mjs'
import {UserRound,CircleHelp,MessagesSquare,FolderInput,Archive,ArchiveRestore,Mail,GitBranch,Copy,ArrowDownUp,ChevronsLeft,ChevronsRight} from 'lucide-react'
import {homeRows} from './phone-home.mjs'
import {sidebarLists,pathGroup} from './sidebar-state.mjs'
import './sidebar.css'
import {Web,Split} from './browser.jsx'
import {windowRequest} from './window-request.mjs'
import {quickScreenRequest} from './screen-intent.mjs'
import {studioBrief,localStudioTask} from './studio-brief.mjs'
import {ComputerPanel,WindowSession} from './desktop.jsx'
import {Editor} from './ide.jsx'
import './style.css'
import './studio.css'
import './ide.css'
import './surfaces.css'

function ago(at){
  const days=(Date.now()-at)/86400000
  return days<1/1440?tr('刚刚'):days<1/24?Math.floor(days*1440)+tr(' 分'):days<1?Math.floor(days*24)+tr(' 时'):days<7?Math.floor(days)+tr(' 天'):new Date(at).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})
}
const suggestions=[
  [Blocks,'创建应用','帮我在当前文件夹里创建一个小应用。先和我确认功能和技术方案。'],
  [CodeXml,'编写脚本','帮我写一个 Python 脚本，完成以下任务：\n'],
  [ScanSearch,'理解项目','请查看这个项目的目录结构，解释主要模块的职责，告诉我从哪里开始阅读代码。']
]
function SkyMouse({active,starting,open,stop,picker}){
  const label='Skymouse · '+tr(starting?'正在连接，点击取消':active?'停止共享窗口':'操作屏幕')
  return <button type="button" className="skyMouse" onContextMenu={e=>{e.preventDefault();if(!active&&!starting)picker()}} title={active||starting?label:label+' · '+tr('本轮跨屏找窗口，常规操作自动执行。右键手动选窗。')} aria-label={label} aria-pressed={!!active} aria-busy={starting} onClick={active||starting?stop:open}>
    {starting?<LoaderCircle size={20} className="spin" aria-hidden="true"/>:<>
    <svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true" fill="currentColor" fillRule="evenodd">
      <path d="M16 2Q20 0 23 5Q29 5 29 11Q34 16 29 21Q29 27 23 27Q20 32 16 30Q11 32 8 27Q2 27 3 21Q-2 16 3 11Q2 5 9 5Q11 0 16 2Z M10 9Q9 9 9.5 11L14 23Q15 25 16 23L18 18L23 16Q25 15 23 14Z"/>
    </svg></>}
  </button>
}
function Sidebar({s,act,modal,menu,hide,connect,starting,startDesktop}){
  const [fold,F]=useState({})
  const [all,A]=useState({})
  const drag=useRef(null)
  const groups=sidebarLists(s,homeRows(s.history))
  const labels=s.railLabels??(window.innerWidth>=1200)
  function sortable(group,id){
    const ok=()=>drag.current?.group===group&&drag.current.id!==id
    const after=e=>e.clientY>=e.currentTarget.getBoundingClientRect().top+e.currentTarget.offsetHeight/2
    return {draggable:true,onDragStart:e=>{
      drag.current={group,id};e.dataTransfer.effectAllowed='move'
      e.dataTransfer.setData('application/x-techcode-sort','1')
    },onDragOver:e=>{
      if(ok()){e.preventDefault();e.dataTransfer.dropEffect='move';e.currentTarget.dataset.drop=after(e)?'after':'before'}
    },onDragLeave:e=>{if(!e.currentTarget.contains(e.relatedTarget))delete e.currentTarget.dataset.drop},
    onDrop:e=>{
      if(ok()){e.preventDefault();act('sideMove',{...drag.current,target:id,after:after(e)})}
      delete e.currentTarget.dataset.drop
    },onDragEnd:()=>{drag.current=null;document.querySelectorAll('.sRow[data-drop]').forEach(x=>delete x.dataset.drop)},
    onKeyDown:e=>{
      if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){
        e.preventDefault()
        const list=groups.get(group),down=e.key==='ArrowDown'
        const target=list[list.findIndex(r=>r.id===id)+(down?1:-1)]?.id
        if(target)act('sideMove',{group,id,target,after:down})
      }
    }}
  }
  useEffect(()=>F(old=>({...old,[s.project]:false})),[s.project,s.chat])
  function earlier(row){
    if(!row.older?.length)return null
    const open=fold[row.id]??row.older.some(c=>c.id===s.chat||s.pool.some(job=>job.id===c.id))
    return <div className="phoneEarlier">
      <button className="phoneFold" aria-expanded={open} aria-label={'更早的手机对话 · '+row.older.length} onClick={()=>F(old=>({...old,[row.id]:!open}))}>
        <I size={13} icon={open?ChevronDown:ChevronRight}/>更早的记录 · {row.older.length}
      </button>
      {open&&row.older.map(c=><div key={c.id} className={'sRow convo '+(s.chat===c.id?'current':'')} onContextMenu={e=>{e.preventDefault();menu('row',{c})(e)}}>
        {c.unread&&<span className="unreadDot" aria-label="未读"/>}
        <button className="mainLink" title={c.title+' · '+new Date(c.updated).toLocaleString()} onClick={()=>act('open',{id:c.id})}>
          <span className="truncate" dir="auto">{c.title!=='手机端'?c.title:c.lastPrompt?.trim()||c.title}</span>
          <small className="truncate">{c.lastModel||providers[c.provider]?.title} · {new Date(c.updated).toLocaleString(undefined,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</small>
        </button>
        <span className="age">{jobName[s.pool.find(j=>j.id===c.id)?.status]||ago(c.updated)}</span>
        <IconBtn icon={MoreHorizontal} size={15} label="历史对话选项" onClick={menu('row',{c})}/>
      </div>)}
    </div>
  }
  function chats(list,group){
    return <>
      {(all[group]?list:list.slice(0,8)).map(c=><Fragment key={c.id}><div {...sortable(group,c.id)} onContextMenu={e=>{e.preventDefault();menu('row',{c})(e)}} className={'sRow convo '+(s.chat===c.id?'current':'')}>
        {c.unread&&<span className="unreadDot" aria-label="未读"/>}
        <button className="mainLink" title={c.title} onMouseEnter={scrollTitle} onFocus={scrollTitle} onClick={()=>act('open',{id:c.id})}><span className="scrollTitle truncate"><span>{c.title}</span></span></button>
        <span className={'age '+(s.pool.some(j=>j.id===c.id)?'warm':'')}>{jobName[s.pool.find(j=>j.id===c.id)?.status]||ago(c.updated)}</span>
        <IconBtn icon={MoreHorizontal} size={15} label="对话选项" onClick={menu('row',{c})}/>
      </div>{earlier(c)}</Fragment>)}
      {list.length>8&&<button className="more link" onClick={()=>A({...all,[group]:!all[group]})}>{all[group]?'收起':'显示更多'}</button>}
    </>
  }
  const loose=groups.get('loose')||[],pinned=groups.get('pin')||[]
  const collapsed=s.sideFold||{}
  const toggle=(group,text)=><button className="foldGroup" aria-expanded={!collapsed[group]} onClick={()=>act('sideFold',{group,closed:!collapsed[group]})}>
    {tr(text)}<I size={13} icon={collapsed[group]?ChevronRight:ChevronDown}/>
  </button>
  const projectRows=group=>(groups.get(group)||[]).map(({id:p})=>{
    const active=!s.standalone&&s.project===p,pinnedFolder=s.pins?.[p],open=fold[p]===undefined?(active||pinnedFolder):!fold[p]
    const recent=groups.get('chat:'+p)||[]
    return <div key={p} className="projectGroup">
      <div {...sortable(pathGroup(s,p),p)} className={'sRow projectLink '+(pinnedFolder?'pinnedFolder ':'')+(active?'active':'')} onContextMenu={e=>{e.preventDefault();menu('actions',{project:p})(e)}}>
        <button className="mainLink" title={p} onClick={()=>active?F({...fold,[p]:open}):act('project',{path:p})}>
          <I icon={pinnedFolder?Pin:open?FolderOpen:Folder} size={17}/><span className="truncate">{projectName(s,p)}</span>
        </button>
        <IconBtn icon={MoreHorizontal} label="项目选项" size={16} onClick={menu('actions',{project:p})}/>
        <IconBtn icon={SquarePen} label="在项目中新建对话" size={15} onClick={()=>{F({...fold,[p]:false});act('project',{path:p})}}/>
      </div>
      {open&&(recent.length?chats(recent,'chat:'+p):<p className="noChat">暂无对话</p>)}
    </div>
  })
  return <aside className={'sidebar '+(labels?'labels':'compact')}>
    <div className="brand drag"><button className="brandPet" aria-label="小红" title="打开快捷对话" onClick={()=>act('quick')}><img src="./xiaohong.webp" alt=""/></button><b>TechCode</b>
      <IconBtn icon={labels?ChevronsLeft:ChevronsRight} aria-expanded={labels} label={labels?'隐藏导航名称':'显示导航名称'} onClick={()=>act('sideLabels',{value:!labels})}/>
      <IconBtn icon={PanelLeftClose} label="收起侧栏" onClick={hide}/>
    </div>
    <nav>
      <button className={!s.current?'sel':''} onClick={()=>act('new')}><I icon={SquarePen}/>新对话<kbd>Ctrl N</kbd></button>
      <button onClick={()=>modal({type:'search'})}><I icon={Search}/>搜索<kbd>Ctrl K</kbd></button>
      <button onClick={()=>modal({type:'pref',tab:'memory'})}><I icon={Brain}/>记忆与上下文</button>
      <div className="rail">
      <button className="sel" title="对话" onClick={()=>modal({type:'search'})}><I icon={MessageCircle}/>全部对话</button>
      <button title="新建项目" onClick={()=>modal({type:'group'})}><I icon={FolderPlus}/>新建项目</button>
      <button title="模型连接" onClick={()=>connect()}><I icon={Layers3}/>模型连接</button>
      <button title="插件与技能" onClick={()=>modal({type:'ext'})}><I icon={Puzzle}/>插件与技能</button>
      <button title="Agent 协作" onClick={()=>modal({type:'pref',tab:'team'})}><I icon={Users}/>Agent 协作{teamFor(s).enabled&&<span className="dot on"/>}</button>
      <button title="任务队列" onClick={()=>modal({type:'queue'})}><I icon={ListChecks}/>任务队列{s.pool.length>0&&<kbd className="count">{s.pool.length}</kbd>}</button>
      <button title="定时任务" onClick={()=>modal({type:'timed'})}><I icon={CalendarClock}/>定时任务</button>
      {s.os==='Windows'&&<button title="快应用" onClick={()=>act('localTools')}><I icon={Blocks}/>快应用</button>}
      <button title="TechCode 回收站" onClick={()=>modal({type:'recycle'})}><I icon={Trash2}/>TechCode 回收站</button>
      <button title="已归档" onClick={()=>modal({type:'archive'})}><I icon={Archive}/>已归档</button>
      <div className="spacer"/>
      <button title="登录与关联账号" onClick={()=>modal({type:'pref',tab:'accounts'})}><I icon={UserRound}/>登录与关联账号</button>
      </div>
    </nav>
    <div className="groups">
      {!!s.mobileDrafts?.length&&<div className="looseChats">
        <div className="groupLabel">{toggle('drafts','草稿')}<span className="age">{s.mobileDrafts.length}</span></div>
        {!collapsed.drafts&&s.mobileDrafts.map(row=><div className="sRow convo" key={row.id}>
          <button className="mainLink" title={row.title} onClick={()=>act('openMobileDraft',{id:row.id})}><span className="scrollTitle truncate"><span>{row.title}</span></span></button>
        </div>)}
      </div>}
      {(pinned.length>0||groups.has('pinnedProjects'))&&<div className="pinned"><div className="groupLabel">{toggle('pin','已置顶')}</div>
        {!collapsed.pin&&<>{projectRows('pinnedProjects')}{chats(pinned,'pin')}</>}</div>}
      {loose.length>0&&<div className="looseChats"><div className="groupLabel">{toggle('loose','最近对话')}</div>{!collapsed.loose&&chats(loose,'loose')}</div>}
      <div className="groupLabel">{toggle('projects','项目')}<span className="spacer"/><IconBtn icon={ArrowDownUp} label="侧栏排序" size={15} onClick={menu('sideSort')}/>
        <IconBtn icon={Plus} label="创建项目" size={16} onClick={()=>modal({type:'group'})}/><IconBtn icon={FolderPlus} label="添加项目" size={16} onClick={()=>act('project')}/></div>
      {!collapsed.projects&&projectRows('projects')}
    </div>
    <div className={s.computerEnabled?"sidefoot withSky":"sidefoot"}>
      <button className="btnSettings" title={tr('设置')} onClick={()=>modal({type:'pref'})}><I icon={Settings}/>设置</button>
      <IconBtn icon={Smartphone} label="手机接力" onClick={()=>modal({type:'pref',tab:'accounts'})}/>
      <IconBtn icon={CircleHelp} label="帮助与版权" className={s.update?.available?'liveWeb':''} onClick={()=>modal({type:'help'})}/>
      <IconBtn icon={ChartColumn} label="用量统计" onClick={()=>modal({type:'pref',tab:'usage'})}/>
      <button title={'TechCode 框架 '+s.engine} className="engine" onClick={()=>modal({type:'help'})}><span className={s.engine?'dot on':'dot'}/>{s.engine?'v'+s.engine:'检查框架'}</button>
      {s.computerEnabled&&<SkyMouse active={s.computerActive} starting={starting} picker={()=>modal({type:'computer'})} open={startDesktop} stop={()=>act('computer',{kind:'stop'})}/>}
    </div>
  </aside>
}
function RecycleDialog({s,act,close}){
  const [list,setList]=useState(null),[v,V]=useState(''),[target,setTarget]=useState(null)
  const [busy,B]=useState(false),[report,R]=useState(null)
  async function empty(){
    if(busy)return
    B(true)
    try{
      const result=await manage('binEmpty',{token:target.token})
      if(result)R(result)
      setList(await manage('binList')||[])
      setTarget(null)
    }finally{B(false)}
  }
  const manage=(type,a={})=>act('manage',{type,...a})
  useEffect(()=>{manage('binList').then(rows=>setList(rows||[]))},[])
  async function finish(type,a){
    if(await manage(type,a)){
      setList(rows=>rows.filter(c=>c.ticket!==a.ticket))
      setTarget(null)
    }
  }
  const rows=(list||[]).filter(c=>c.broken||(c.title+' '+projectName(s,c.project)).toLowerCase().includes(v.trim().toLowerCase()))
  if(target?.batch)return <Dialog key="batch" title="清空 TechCode 回收站？" styleName="choice" close={()=>{if(!busy)setTarget(null)}}>
    <p>对话总数 {target.count}</p><p>全部记录和附件将移至系统回收站，包括搜索隐藏项。TechCode 内无法恢复。</p>
    <p className="fine">关联的加密手机草稿将随对话移走，仅保存在本次会话的草稿会清除。</p>
    <p className="fine">只清理可验证归属的空对话目录。项目文件、非空目录及系统回收站中原有内容不动。</p>
    {!!target.skipped&&<p>跳过 {target.skipped}</p>}
    <div className="actionrow"><button autoFocus className="btn" disabled={busy} onClick={()=>setTarget(null)}>取消</button>
      <button className="btn danger" disabled={busy||!target.count} onClick={empty}>{busy?'正在清空…':'确认清空'}</button></div>
  </Dialog>
  if(target)return <Dialog key="transfer"  title="移至系统回收站" styleName="rename" close={()=>setTarget(null)}>
    <p className="truncate"><b>{target.title}</b></p>
    <p>移走后无法在 TechCode 内恢复。</p>
    <p className="fine">关联的加密手机草稿将随对话移走，仅保存在本次会话的草稿会清除。</p>
    {target.cleanup&&<><p>将尝试清理此对话专用的空目录。</p><small className="pathLine">{target.project}</small></>}
    <div className="actionrow">
      <button autoFocus type="button" className="btn" onClick={()=>setTarget(null)}>取消</button>
      <button type="button" className="btn danger" onClick={()=>finish('binTransfer',target)}>移至系统回收站</button>
    </div>
  </Dialog>
  return <Dialog key="recycle" title="TechCode 回收站" close={close} styleName="plans">
    <div className="sectionTop"><span className="fine">对话总数 {list?.length??0}</span>
      <button className="btn danger" disabled={!list?.length} onClick={async()=>{
        const preview=await manage('binEmptyPreview')
        if(preview)setTarget({...preview,batch:true})
      }}><Trash2 size={15}/>清空回收站</button></div>
    {report&&<p role="status" className="fine">已移至系统回收站 {report.moved} · {tr('跳过')} {report.skipped} · {tr('清理空目录')} {report.cleaned} · {tr('保留独立目录')} {report.kept}</p>}
    <div className="inputField"><I icon={Search}/><input placeholder="搜索对话标题或项目名称" autoFocus value={v} onChange={e=>V(e.target.value)}/></div>
    <div className="archiveList">
      {rows.map(c=>c.broken?<p className="fine" key={c.ticket}>记录或目录已变化，请重新核对。</p>:<div key={c.ticket}><span><b className="truncate" title={c.title}>{c.title}</b><small className="truncate" title={c.project}>{c.standalone?tr('独立对话'):projectName(s,c.project)} · {ago(c.at)}</small></span>
        <button className="btn" onClick={()=>finish('binRestore',{ticket:c.ticket})}><ArchiveRestore size={15}/>恢复对话</button>
        <IconBtn icon={Trash2} label="移至系统回收站" onClick={async()=>setTarget(await manage('binPreview',{ticket:c.ticket}))}/>
      </div>)}
      {list&&!rows.length&&<p className="empty">没有匹配的对话</p>}
    </div>
  </Dialog>
}
function Archived({s,act,close}){
  const [v,V]=useState('')
  const rows=s.archive.filter(c=>logic('chats',c.title+' '+projectName(s,c.project),v.trim()))
  return <Dialog title="已归档" close={close} styleName="plans">
    <div className="inputField"><I icon={Search}/><input placeholder="搜索对话标题或项目名称" autoFocus value={v} onChange={e=>V(e.target.value)}/></div>
    <div className="archiveList">
      {rows.map(c=><div key={c.id}><span><b className="truncate" title={c.title}>{c.title}</b><small className="truncate">{c.standalone?tr('独立对话'):projectName(s,c.project)} · {ago(c.archived)}</small></span>
        <button className="btn" onClick={async()=>{if(await act('manage',{type:'restore',id:c.id}))close()}}><ArchiveRestore size={15}/>恢复对话</button></div>)}
      {!rows.length&&<p className="empty">{v?'没有匹配的对话':'没有已归档的对话'}</p>}
    </div>
  </Dialog>
}
function SearchDialog({s,close,act,workspace}){
  const [v,V]=useState(''),[sel,S]=useState(0)
  const history=workspace?s.history.filter(c=>c.project===workspace):s.history
  const rows=[]
  for(const c of history){
    if(logic('chats',c.title+' '+projectName(s,c.project)+' '+c.project,v))rows.push(c)
    if(rows.length===80)break
  }
  const results=useRef()
  useEffect(()=>{results.current?.children[sel]?.scrollIntoView({block:'nearest'})},[sel])
  const choose=c=>{close();act('open',{id:c.id,workspace})}
  return <Dialog title={tr(workspace?'工作目录中的对话':'搜索对话')} close={close} styleName="searchModal">
    {workspace&&<small className="pathLine" title={workspace}>{workspace}</small>}
    <div className="inputField"><I icon={Search}/><input autoFocus value={v} placeholder="搜索对话标题或项目名称" onChange={e=>{V(e.target.value);S(0)}} onKeyDown={e=>{
      if(e.nativeEvent.isComposing||!rows.length)return
      if(e.key==='Enter')choose(rows[sel])
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();S((sel+rows.length+(e.key==='ArrowUp'?-1:1))%rows.length)}
    }}/></div>
    <div className="searchResults" ref={results}>{rows.map((r,i)=><button className={i===sel?'sel':''} key={r.id} onClick={()=>choose(r)}>
      <Logo id={r.provider}/><span className="truncate">{r.title}</span><small title={r.project}>{dots(projectName(s,r.project),15)}</small>
    </button>)}{!rows.length&&<p className="empty">{history.length?'没有匹配的对话':'开始对话后就可以在这里搜索'}</p>}</div>
  </Dialog>
}

function App(){
  const [s,S]=useReducer(reconcileWindowState,undefined)
  const [drafts,writeSlot]=useReducer(composerSlots,null,()=>new Map())
  const [takingDraft,takeDraft]=useState(null)
  const [dictating,dictate]=useState(null)
  const draftKey=composerKey(s),entry=drafts.get(draftKey)||blankComposer
  const {draft,files,chosen,omitMemory}=entry
  const {D,F,C,hideTurn}=useMemo(()=>composerFields(writeSlot,draftKey),[draftKey])
  const patchRevision=useRef()
  if(patchRevision.current!==s?.logicView?.revision){
    patchRevision.current=s?.logicView?.revision
    activateLogic(s?.logicView?.rows)
  }
  const [pinnedSide,L]=useState(window.innerWidth>900),[panel,R]=useState(false)
  const [drawer,setDrawer]=useState(false)
  const [compact,compactNav]=useState(false)
  const [modal,M]=useState(null),[pop,P]=useState(null),[toast,T]=useState(''),[bootErr,B]=useState('')
  const area=useRef(),timer=useRef(),ignoreEnter=useRef(false),sending=useRef(new Set()),finding=useRef(null)
  const [outbox,setOutbox]=useState([]),sendPending=outbox.length>0,submitting=outbox.includes(draftKey)
  const chatRef=useRef(),opening=useRef(null)
  const [starting,setStarting]=useState(false)
  const [screenOffer,offerScreen]=useState(null)
  const composeRef=useRef()
  composeRef.current={draftKey,entry,state:s}
  // Keep unfinished answers only in renderer memory while the request is pending.
  const replies=useRef(new Map())
  useEffect(()=>{
    for(const [id,chat] of replies.current){
      if(chat.id===s?.chat?!s.pending.some(q=>q.callId===id):!s?.pool.some(j=>j.id===chat.id))
        replies.current.delete(id)
    }
  },[s?.chat,s?.pending,s?.pool])
  const [code,codeMode]=useState(false),[unsaved,dirty]=useState(0)
  const activeTab=useRef(null)
  const [pane,AUX]=useState(''),[webAlive,live]=useState(false),[webWidth,WW]=useState(480)
  // Keep the desktop pin preference independent of a short-lived narrow-screen drawer.
  const docked=!code&&['web','docs','workers','terminal'].includes(pane)
  useLayoutEffect(()=>{
    const query=matchMedia('(max-width: '+(panel?1070:1010)+'px)')
    const update=()=>compactNav(!code&&(panel||docked)&&query.matches)
    update();query.addEventListener('change',update)
    return()=>query.removeEventListener('change',update)
  },[panel,docked,code])
  const overlay=compact&&drawer
  const side=compact?drawer:pinnedSide
  function toggleNav(){
    P(null)
    if(compact){
      if(drawer)requestAnimationFrame(()=>document.querySelector('.reopenNav')?.focus())
      setDrawer(!drawer)
    }
    else L(!pinnedSide)
  }
  useLayoutEffect(()=>{setDrawer(false)},[compact,code,pane,panel,s?.chat,!!modal])
  useLayoutEffect(()=>{
    if(!overlay)return
    document.querySelector('.sidebar .brand button:last-child')?.focus()
  },[overlay])
  const [selection,chooseAgent]=useState(null)
  const [docs,DOC]=useState([]),[doc,Doc]=useState('')
  const [intentRequest,invite]=useState(null)
  const [clip,setClip]=useState(null)
  useLayoutEffect(()=>{
    setClip(null)
    invite(null)
    M(old=>old?.type==='voiceRoom'?null:old)
  },[s?.project,s?.chat])
  useLayoutEffect(()=>{DOC([]);Doc('');AUX(old=>old==='docs'||old==='terminal'?'':old)},[s?.project])
  const activeCreation=useRef(null),autoPreview=useRef(null)
  function peek(name,review){
    if(!previewable(name))return false
    autoPreview.current=null
    invite(review?.readPage?{...review,name,thread:s.chat,project:s.project}:review?.task||review?.localMove?review:null)
    setClip(null)
    DOC(old=>old.includes(name)?old:[...old.slice(-11),name]);Doc(name)
    showPane('docs');return true
  }
  function showPane(id){R(false);AUX(id)}
  // Show the actual artifact without reopening old results on startup, taking
  // over a manually opened panel, or moving focus out of the composer.
  useLayoutEffect(()=>{
    const last=s?.current?.turns.at(-1)
    const key=last?.id&&JSON.stringify([s.project,s.chat,last.id])
    const running=activeCreation.current
    activeCreation.current=last?.status==='running'?key:null
    if(!key||running!==key||last.status!=='done'||!last.studioProgress||
      last.timer||last.companion||last.originProject||last.borrowed||
      modal||pop||code||overlay||panel||clip||window.innerWidth<1010||document.hidden)return
    if(pane&&!(pane==='docs'&&autoPreview.current===JSON.stringify([s.project,s.chat,doc])))return
    const made=last.items.filter(i=>i.done&&!i.failed&&i.patch&&
      (i.tool==='CreateOffice'&&i.verifiedSlides&&i.office||i.tool==='CreateVideo'&&i.video))
    const output=made.length===1||made.length===2&&made[0].office&&made[1].video?made.at(-1):null
    const revision=last.studioProgress.stage==='revision'&&output?.office&&{readPage:last.studioProgress.index,source:output.office.sha256}
    if(output&&peek(output.summary,revision))autoPreview.current=JSON.stringify([s.project,s.chat,output.summary])
  })
  function showCode(v){codeMode(v);showPane(v?'agent':'');P(null)}
  function toggleTerminal(){
    if(pane==='terminal'){AUX('');focus();return}
    const p=terminalPool(s.project)
    if(!p.shells.length){p.shell=0;p.shells.push(newShell(s.project))}
    showPane('terminal')
  }
  function diagnose(note){
    showPane('agent')
    D(value=>'/plan '+note+(value?'\n\n'+value:''))
    focus()
  }
  const picked=useRef(null)
  const locked=['running','queued'].includes(s?.current?.turns.at(-1)?.status)
  chatRef.current=s?.chat
  useWallpaper(s)
  useLayoutEffect(()=>{document.documentElement.dataset.repairs=repairLabels(s)},[s?.repairView,s?.version])
  useLayoutEffect(()=>{
    document.documentElement.dataset.palette=s?.palette||'red'
    document.documentElement.dataset.theme=s?.theme||'system'
  },[s?.theme,s?.palette])
  const notify=m=>{clearTimeout(timer.current);T(m);timer.current=setTimeout(()=>T(''),3600)}
  const focus=()=>requestAnimationFrame(()=>area.current?.focus())
  const closeModal=()=>M(null)
  const menu=(type,extra)=>e=>P(pop?.anchor===e.currentTarget?null:{type,anchor:e.currentTarget,...extra})
  function connect(id){
    P(null)
    if(locked){notify('请先打开新对话。当前任务可继续在后台运行。');return}
    M({type:'connect',id:id||((!s.saved.openai&&s.provider==='local')?'openai':s.provider)})
  }
  function showMedia(m){
    if(m.data.raw&&clipName.test(m.data.name)){setClip(m);P(null);showPane('docs')}
    else M(m)
  }
  const uploads=useMedia({key:draftKey,project:s?.project,chat:s?.chat,files,F,locked,notify,M:showMedia,focus,draft})
  const {media,add}=uploads
  useLayoutEffect(()=>{
    const other=[...drafts.entries()].some(([k,v])=>k!==draftKey&&(v.draft?.trim()||v.files?.length||v.chosen?.length))
    const issues=composerBlocks({ready:!!s,other,dirty:unsaved,draft:!!draft.trim(),files:files.length,chosen:chosen.length,
      attachment:uploads.hasDraft,loading:uploads.busy,sending:sendPending})
    const data=document.documentElement.dataset
    data.updateReasons=issues.join(',')
    data.updateClear=issues.length?'0':'1'
  })
  async function act(op,a,keepComposer=false){
    if(op!=='effort')P(null)
    if(op==='updateInstall')M(m=>m?.type==='upgrade'?{...m,installIssue:''}:m)
    try{
      const data=await call(op,a)
      if(!data)return
      if(op==='attach')add(data)
      if(op==='theme')S(prev=>({...prev,theme:data}))
      if(data.history){
        if(op==='group'&&a.id){writeSlot({type:'move',key:a.id});uploads.clear(a.id)}
        if((op==='send'&&!keepComposer)||(op==='follow'&&['queue','insert'].includes(a.kind))){
          const nextKey=op==='send'&&!s.chat?data.chat:null
          writeSlot({type:'accepted',key:draftKey,sent:entry,nextKey})
          uploads.accepted(nextKey)
        }
        if(op==='new'&&!s.chat&&draftKey===composerKey(data)){
          writeSlot({type:'accepted',key:draftKey,sent:entry})
          uploads.accepted()
        }
        if(op==='workspaceFile')picked.current={project:data.project,name:data.openFile}
        S(data)
        if(code&&['project','workspaceChat','open'].includes(op))showPane('agent')
        if(['open','project','new','workspaceChat'].includes(op)||op==='send'&&[s.chat,data.chat].includes(chatRef.current))focus()
        if(op==='select'&&s.provider!==data.provider&&s.current)notify('服务商已切换 · 在新对话中继续')
      }
      return data
    }catch(e){
      if(op==='updateInstall')M(m=>m?.type==='upgrade'?{...m,installIssue:e.message}:m)
      else notify(e.message)
      // A rejected click must leave the draft intact and show the latest queue.
      if(op==='follow'&&a?.item){
        const latest=await call('init').catch(()=>null)
        if(latest?.chat!==a.id||latest.current?.turns.at(-1)?.id!==a.turn)return
        S(prev=>prev.chat!==a.id||prev.current?.turns.at(-1)?.id!==a.turn||prev.current.followups!==s.current?.followups
          ?prev:{...prev,current:{...prev.current,paused:latest.current.paused,followups:latest.current.followups}})
      }
    }
  }
  async function startDesktop(){
    if(opening.current||s.computerActive)return
    const request=act('computer',{kind:'desktop',scope:scope(s)})
    opening.current=request
    setStarting(true)
    try{
      const result=await request
      if(result?.computerActive?.token&&chatRef.current===s.chat)focus()
      return result?.computerActive?.token
    }finally{
      if(opening.current===request){opening.current=null;setStarting(false)}
    }
  }
  async function sendWithDesktop(){
    if(!screenOffer||screenOffer.entry!==entry||screenOffer.key!==draftKey||opening.current||finding.current)return
    const token=await startDesktop()
    if(!token)return
    let sent
    try{
      if(composeRef.current.entry===entry&&composeRef.current.draftKey===draftKey)sent=await send(undefined,token)
    }finally{
      if(!sent)await act('computer',{kind:'abandon',token})
      offerScreen(null)
    }
  }
  async function deliver(op,args,keep=false){
    // Enter and clicks may arrive before React has committed the busy state.
    if(sending.current.has(draftKey))return
    sending.current.add(draftKey)
    setOutbox([...sending.current])
    try{return await act(op,args,keep)}
    finally{sending.current.delete(draftKey);setOutbox([...sending.current])}
  }
  async function follow(kind){
    if(dictating){notify('请先结束听写，核对草稿后发送。');return}
    if(!draft.trim())return
    if(uploads.busy||media.length||files.length||chosen.length){notify('排队和插入仅支持文字，请先移除附件。');return}
    return deliver('follow',{id:s.chat,turn:s.current.turns.at(-1).id,text:draft.trim(),kind,omitMemory,editor:code?activeTab.current:undefined})
  }
  async function send(goal,connected,named=false){
    if(opening.current&&!connected){
      const state=await opening.current
      if(!state?.computerActive?.token||composeRef.current.entry!==entry||composeRef.current.draftKey!==draftKey)return
      connected=state.computerActive.token
    }
    if(dictating){notify('请先结束听写，核对草稿后发送。');return}
    const command=!goal?.text&&!locked&&/^\/(persistent|持续(?:模式)?|goal|目标)(?:\s+([\s\S]*))?$/i.exec(draft.trim())
    if(command){
      M({type:'goal',preferred:/^(?:goal|目标)$/i.test(command[1])?'bounded':'persistent',instruction:command[2]||''})
      return
    }
    const resume=!!goal?.previous
    // Only send the text visible in the goal editor. Never append the old draft.
    const prompt=goal?.text||draft.trim()
    if(!prompt||sending.current.has(draftKey)||uploads.busy)return
    if(locked)return resume?undefined:follow('queue')
    if(!goal?.text&&!connected&&offlineSlide){
      const {name,page}=offlineSlide
      peek(name,{name,page,thread:s.chat,project:s.project,localMove:offlineSlide})
      return
    }
    // Resolve the PDF choice before asking for a model. A scoped attachment
    // may be sufficient for a local export even with no provider configured.
    const selected=resume?[]:uploads.payload()
    if(!selected)return
    const studioLocal=!code&&!goal?.text&&!connected&&!s.computerActive&&!chosen.length&&!files.length&&
      localStudioTask(studioBrief({mode:s.mode,prompt,mediaInput:selected,turns:[s.current?.turns.at(-1),{prompt}]}))
    if(localMaterial&&!goal?.text&&!studioLocal){notify('本机排版条件已变化，请核对附件后重新发送。');return}
    // A fully specified, host-checked button sequence needs no model.
    // Never skip connection for an unbound instruction or for model-assisted clicks.
    const single=!studioLocal&&!goal?.text&&!s.computerActive?.guide&&s.computerEnabled&&
      s.mode==='review'&&!files.length&&!chosen.length&&!media.length
    const quick=single&&quickScreenRequest(prompt)
    const localIntent=!!(!code&&quick&&['auto','full'].includes(s.access))
    const localControl=localIntent&&!!(named||s.computerActive?.displays&&s.computerActive?.token)
    if(!studioLocal&&!localControl&&!(localIntent&&!connected&&!s.computerActive)&&(s.provider==='local'?!s.local.includes(s.models.local):!s.saved[s.provider])){
      // A transient startup catalog timeout should not turn a plain follow-up
      // into a trip through Settings. Retry discovery once, never generation.
      if(s.provider!=='local'||!s.models.local||goal?.text||code||connected||s.computerActive||
        files.length||chosen.length||media.length||quick){connect(s.provider);return}
      const target=x=>JSON.stringify([x.chat,x.project,x.provider,x.models.local,x.localService,
        x.access,x.mode,x.current?.turns.at(-1)?.id,x.current?.turns.at(-1)?.status,x.computerActive?.token])
      const expected=target(s)
      sending.current.add(draftKey)
      setOutbox([...sending.current])
      let checked
      try{checked=await call('check',{id:'local'})}
      catch{checked=null}
      finally{sending.current.delete(draftKey);setOutbox([...sending.current])}
      const now=composeRef.current
      if(!now.state||now.entry!==entry||now.draftKey!==draftKey||target(now.state)!==expected||
        checked&&target(checked)!==expected)return
      if(!checked?.local.includes(s.models.local)){connect('local');return}
    }
    if(!s.engine){notify('请检查 TechCode 安装');M({type:'pref'});return}
    if(single&&!connected&&!s.computerActive){
      if(quick||windowRequest(prompt)){
        if(finding.current)return
        if(['auto','full'].includes(s.access)&&quick){
          const ticket={};finding.current=ticket
          setOutbox(prev=>[...prev,draftKey])
          let token,sent
          try{
            const result=await act('computer',{kind:'named',scope:scope(s),prompt})
            token=result?.token
            if(finding.current!==ticket||chatRef.current!==s.chat||!result)return
            if(token){sent=await send(undefined,token,true);return sent}
            if(result.pick){
              notify(tr(result.reason||'请补充目标窗口的名称或所在屏幕后再发送。'))
              return
            }
          }finally{
            if(token&&!sent)await act('computer',{kind:'abandon',token})
            if(finding.current===ticket)finding.current=null
            setOutbox([...sending.current])
          }
        }
        offerScreen({entry,key:draftKey})
        return
      }
    }
    return deliver('send',{...scope(s),omitMemory:!resume&&omitMemory,computer:resume?undefined:connected||s.computerActive?.token,editor:code&&!resume?activeTab.current:undefined,goal:goal?.text?goal:undefined,prompt,files:resume?[]:files,media:selected,studioLocal,localControl,localArtwork:!!localArtwork&&!goal?.text,extensions:resume?[]:chosen.map(x=>x.id)},resume)
  }
  useEffect(()=>{
    const stop=window.desktop.listen(e=>{
      if(e.type==='exit-dialog'){P(null);M({type:'exit',request:e});return}
      if(e.type==='ide')showCode(true)
      if(e.type==='web-show'){live(true);showPane('web')}
      if(e.type==='web-close'){live(false);AUX(k=>k==='web'?'':k)}
      if(e.type==='web-hide')AUX('')
      if(e.type==='computer'){S(prev=>prev&&({...prev,...e.info}));if(e.message)notify(tr(e.message));return}
      if(e.type==='tty')return
      if(e.type==='finished'&&e.id!==chatRef.current)notify((e.intentDraft?tr('意图锁'):e.status==='done'?'已完成':e.status==='error'?'任务失败':'已停止')+' · '+dots(e.title,22))
      if(e.type==='install-error')notify('未能启动安装程序，请从发布记录手动安装。')
      if(e.type==='pet-error')notify('桌宠暂时不可用，请在设置中重新开启。')
      if(e.type==='route'){
        P(null);M(e.target==='models'?{type:'connect',id:e.id}:e.target==='voice'?{type:'pref',tab:'voice'}:null)
        if(e.target==='chat')focus()
      }
      if(e.type==='sync'){P(null);M(null);S(e.info);return}
      if(e.type==='queue-error')notify('排队消息或定时任务未启动，请检查任务状态。')
      if(e.type==='resync'){S(e.info);return}
      if(e.type==='turn'){S(e);return}
      S(prev=>{
        if(!prev)return prev
        if(e.type==='pet-options')return {...prev,pet:e.pet}
        if(e.type==='timers')return {...prev,timers:e.timers}
        if(e.type==='capacity')return {...prev,used:e.used}
        if(e.type==='status')return {...prev,engine:e.engine}
        if(e.type==='updater')return {...prev,update:e.update}
        if(e.type==='catalog')return {...prev,...e.info}
        if(e.type==='pool')return {...prev,pool:e.pool}
        return prev
      })
    })
    call('init').then(v=>{S(v);live(v.web);if(v.ide)showCode(true);else focus()}).catch(e=>B(e.message))
    return stop
  },[])
  useLayoutEffect(()=>{
    if(!area.current)return
    const el=area.current
    const size=()=>{el.style.height='auto';el.style.height=Math.min(window.innerHeight*0.22,Math.max(40,el.scrollHeight))+'px'}
    size();addEventListener('resize',size)
    return()=>removeEventListener('resize',size)
  },[draft,side,panel,code,pane,s?.chat,Boolean(s?.pending.length)])
  useEffect(()=>{
    function stopOnEscape(e){
      if(e.isTrusted&&e.key==='Escape'&&(finding.current||s?.computerActive?.stopKey==='Esc')){
        finding.current=null
        e.preventDefault()
        e.stopImmediatePropagation()
        call('computer',{kind:'stop'}).catch(()=>notify(tr('无法连接，请刷新后重试。')))
      }
    }
    function key(e){
      if(e.isComposing||e.defaultPrevented||!s)return
      if(!code&&!modal&&!pop&&e.ctrlKey&&e.key==='\u0060'){e.preventDefault();toggleTerminal();return}
      if(e.target.closest?.('.codeSurface,.terminalView')&&!pop&&!modal)return
      if(e.key==='Escape'){
        if(pop){pop.anchor.focus();P(null)}
        else if(modal)closeModal()
        else if(overlay)toggleNav()
        else if(panel)R(false)
        else if(!locked)focus()
      }
      if(e.key==='F1'&&!modal&&!code){e.preventDefault();P(null);M({type:'help',guide:true});return}
      if(e.ctrlKey&&!modal){
        const actions={'n':()=>act('new'),k:()=>M({type:'search'}),o:()=>act('project'),b:()=>{if(!code)toggleNav()},j:()=>{if(pane)AUX('');else if(webAlive&&!panel)act('browser');else R(!panel)},',':()=>M({type:'pref'}),q:()=>act('quit')}
        if(actions[e.key.toLowerCase()]){e.preventDefault();P(null);actions[e.key.toLowerCase()]()}
      }
    }
    window.addEventListener('keydown',stopOnEscape,true)
    window.addEventListener('keydown',key)
    return()=>{window.removeEventListener('keydown',stopOnEscape,true);window.removeEventListener('keydown',key)}
  })
  const [skills,SK]=useState([])
  const pausedSkills=['workshop','ext','learn'].includes(modal?.type)
  useEffect(()=>{
    if(!s||pausedSkills||s.skillTips===false)return
    let live=true
    call('skillList').then(r=>live&&SK(r.map(v=>({...v,id:v.digest,kind:'skill'})))).catch(()=>{})
    return ()=>{live=false}
  },[pausedSkills,s?.skillTips,!!s,s?.chat])
  const announced=useRef(false)
  const newFeatures=s&&!announced.current&&needsHighlights(s.seenHighlights,s.version)
  useEffect(()=>{
    if(!newFeatures||modal||pop||unsaved||uploads.busy||uploads.hasDraft||draft||files.length||chosen.length||
      s.pool.length||s.pending.length||s.computerActive||s.update?.installing)return
    const present=()=>{
      if(document.visibilityState!=='visible'||announced.current)return
      announced.current=true
      M({type:'whatsNew'})
    }
    present()
    document.addEventListener('visibilitychange',present)
    return ()=>document.removeEventListener('visibilitychange',present)
  },[newFeatures,modal,pop,unsaved,uploads.busy,uploads.hasDraft,draft,files,chosen,s?.pool.length,s?.pending.length,s?.computerActive,s?.update?.installing])
  useEffect(()=>{
    if(modal?.type==='whatsNew'&&s&&needsHighlights(s.seenHighlights,s.version)){
      call('highlightsRead',{version:s.version}).catch(()=>{notify('无法记住本次更新记录。')})
    }
  },[modal?.type,s?.version])
  const seenVersion=useRef('')
  useEffect(()=>{
    const u=s?.update
    if(newFeatures||!u?.auto||!u.available||seenVersion.current===u.v)return
    if(u.cached)return
    if(modal?.type==='help'){seenVersion.current=u.v;return}
    if(u.busy||modal||pop||code||unsaved||uploads.busy||uploads.hasDraft||draft||files.length||chosen.length||s.pool.length)return
    seenVersion.current=u.v;M({type:'upgrade'})
  },[s?.update,modal,pop,code,unsaved,uploads.hasDraft,uploads.busy,draft,files,chosen,s?.pool.length])
  if(!s)return <div className="loading">{bootErr||'正在启动…'}</div>
  setLocale(s.language)
  const {provider,project,mode,models}=s
  const local=provider==='local',current=s.current,model=models[provider]
  const connected=local?s.local.includes(model):s.saved[provider]
  const localPlan=!locked&&!s.computerActive&&!code&&media.length>0&&
    studioBrief({mode:s.mode,prompt:draft.trim(),mediaInput:media,files,skills:chosen})
  const localArtwork=localPlan?.photos
  const localMaterial=localPlan?.material
  // An offline shortcut only opens the existing desktop editor and prefills
  // the move. It never dispatches a turn, transfers a draft or grants access.
  const offlineSlide=!connected&&!locked&&!code&&!dictating&&!s.standalone&&mode==='review'&&
    !s.computerActive&&!chosen.length&&!media.length&&!files.length&&!uploads.busy&&!s.current?.followups?.length&&
    slideRequest({project,prompt:draft.trim()})
  const changeModel=(id,model=models[id])=>{
    if(!model||(id==='local'?!s.local.includes(model):!s.saved[id]))return connect(id)
    if(current&&id!==provider){
      const bound=scope(s)
      P(null)
      return act('handoffPreview',{id,model,scope:bound}).then(card=>{
        if(card?.stamp)M({type:'handoff',id,model,bound,card})
      })
    }
    return act('select',{id,model})
  }
  const effort=effortFor(s),approvals=s.pool.filter(j=>j.status==='approval')
  const policy=policyFor(s),growth=capacity(s,draft,uploads.tokens),team=teamFor(s)
  const access=mode==='read'?'read':!s.access||s.access==='default'?(policy.writes?'auto':'ask'):s.access
  const grants=current?.grants?.filter(g=>!!g.assist===(access==='assist'))||[]
  const levels=[
    ['read',BookOpen,'只读分析','仅阅读和搜索工作目录'],
    ['ask',ShieldCheck,'逐项确认','修改文件和运行命令前询问'],
    ['assist',ShieldHalf,tr('帮我批准'),tr('自动批准小型笔记改动，代码和命令先询问')],
    ['auto',FileCode2,'允许修改','普通文件自动写入，命令仍需确认'],
    ['full',Terminal,'完全访问','主 Agent 可直接写入文件和运行命令']
  ]
  const level=levels.find(l=>l[0]===access)||levels[1]
  const projectMenu=e=>{e.preventDefault();menu(s.standalone?'folder':'actions',{project})(e)}
  const settings=tab=>{P(null);M({type:'pref',tab})}
  const theme=t=>act('theme',{theme:t})
  const menuAction=(icon,title,fn,attrs={})=><button onClick={fn} {...attrs}><I icon={icon} size={16}/>{title}</button>
  const edit=async t=>{
    if(submitting||uploads.busy)return
    const restored=recallMessage(entry,media.length,t,!t.originProject||t.originProject===s.project)
    if(!restored){notify('草稿已达到字数限制');return}
    const valid=()=>composeRef.current.entry===entry&&composeRef.current.draftKey===draftKey
    if(restored.copyExtras){
      if(!await uploads.edit(t,valid))return
      C(t.extensions||[])
    }
    if(restored.skipExtras)notify('仅取回文字。附件和工具请重新选择。')
    D(restored.value)
    if(t.omitMemory)hideTurn(true)
    focus()
  }
  const retrieveQueued=async q=>{
    if(takingDraft||submitting||dictating)return
    if(!fitsQueuedDraft(draft,q.text)){notify('草稿已达到字数限制');return}
    takeDraft(draftKey)
    try{
      if(!await act('follow',{id:s.chat,turn:current.turns.at(-1).id,kind:'remove',item:q.id,expected:q.text}))return
      if(q.omitMemory)hideTurn(true)
      D(v=>[v,q.text].filter(Boolean).join('\n'))
      if(chatRef.current===s.chat){
        focus()
        notify('消息已取回，尚未发送。退出前请发送或另存草稿。')
      }
    }finally{takeDraft(null)}
  }
  const append=text=>{
    if(!fitsQueuedDraft(draft,text)){notify('草稿已达到字数限制');return false}
    D(v=>v?v+'\n'+text:text);if(code)showPane('agent');focus();return true
  }
  const backFiles=()=>{AUX(code?'agent':'');if(!code)R(true)}
  const docPane=clip?.key===draftKey&&clip?<ClipPane key={clip.source?.id||clip.data.name} modal={clip} uploads={uploads} locked={locked} covered={!!modal||!!pop||s.phoneWork?.state==='requested'}
    close={()=>{setClip(null);showPane(code?'agent':'')}}/>:doc&&<Documents {...{s,name:doc,files:docs,act,select:peek,intentRequest,hide:()=>showPane(''),back:backFiles,
    append,notify,add:files=>{if(code)showPane('agent');add(files)},remove:name=>{const list=docs.filter(f=>f!==name);DOC(list)
      if(!list.length){Doc('');backFiles()}else if(doc===name)Doc(list.at(-1))
    }}}/>
  const tips=locked||s.skillTips===false||draft.trim().length<3?[]:
    suggestSkills(skills.filter(k=>!chosen.some(c=>c.name===k.name)),draft,Object.fromEntries(skills.map(r=>[r.id,r])),2)
  const petTitle=!s.language||s.language==='zh-CN'?'与'+leadFor(s).name+'对话':tr('对话')+' · '+(s.lead?.name||tr('小红'))
  const suggestion=!locked&&!draft&&!media.length&&!uploads.busy&&!files.length&&!chosen.length&&!current?.followups?.length&&nextPrompt(current?.turns.at(-1),tr)
  const turnGoal=presentedTurn(current?.turns.findLast(t=>t.goal))
  const openGoal=()=>M({type:'goal'})
  async function saveQueueEdit(){
    if(modal?.type!=='queueEdit'||!modal.text.trim())return
    if(await act('follow',{...modal,kind:'edit'}))M(view=>view===modal?null:view)
  }
  const queueTask=current?.turns.at(-1)
  const queueBound=locked&&!!(queueTask?.workPermit||queueTask?.companion)
  const canInsertQueue=locked&&!queueBound&&!current?.paused&&!s.pending.length&&!queueTask?.chatSearch
  const queueRows=current?.followups?.map((q,i)=><div key={q.id}>
      <small>{tr(locked&&!current.paused?'排队中':'已暂停')}{current.followups.length>1?' '+(i+1):''}</small><span className="truncate" title={q.text}>{q.omitMemory&&tr('不计入记忆')+' · '}{q.text}</span>
      {canInsertQueue&&<IconBtn icon={CornerUpRight} size={14} label="插入" onClick={()=>act('follow',{id:s.chat,turn:current.turns.at(-1).id,kind:'promote',item:q.id,expected:q.text,text:q.text})}/>}
      <IconBtn icon={Pencil} label="编辑" size={14} disabled={queueBound} onClick={()=>M({type:'queueEdit',id:s.chat,turn:current.turns.at(-1).id,item:q.id,expected:q.text,text:q.text})}/>
      <button type="button" className="recallQueued" aria-label={tr('取回消息')} title={tr('取回消息')} disabled={!!takingDraft||submitting||!!dictating} onClick={()=>retrieveQueued(q)}>{tr('取回')}</button>
      <IconBtn icon={X} size={14} label="取消消息" onClick={()=>act('follow',{id:s.chat,turn:current.turns.at(-1).id,kind:'remove',item:q.id,expected:q.text})}/>
    </div>)
  const compose=<div className={'composerWrap width '+(!current?'welcomeBox':'')}>
    {!s.pending.length&&<GoalBadge turn={turnGoal} open={openGoal}/>}
    {!modal&&!locked&&/^\/[^\s/\\]{0,72}$/.test(draft)&&<Commands tools={s.os==='Windows'} {...{area,draft,D,focus,act,skills,modal:M}}
      word={local&&connected&&['ollama','compatible'].includes(s.localService?.kind)&&!s.localService.chatOnly&&mode==='review'&&!files.length&&!chosen.length&&!media.length&&!uploads.busy}/>}
    {current?.followups?.length===1&&<div className={'followList single'+(locked?' live':'')}>{queueRows}</div>}
    {current?.followups?.length>1&&<details className={'followList'+(locked?' live':'')}><summary title={current.followups.map(q=>q.text).join(' · ').slice(0,4000)}>{locked&&!current.paused?tr('排队中'):tr('已暂停')} · {current.followups.length+' '+tr('条消息')} · {tr('展开查看')}<span className="followPreview queuedPeek truncate" dir="auto">{'· '+current.followups[0].text}</span></summary>
      {queueRows}</details>}
    {locked&&s.pending.length>0&&<Approval key={s.chat+'/'+s.pending[0].callId} q={s.pending[0]} chat={s.chat} turn={s.current.turns.at(-1).id} more={s.pending.length-1} act={act} replies={replies.current}
      grant={request=>M({type:'grant',request,scope:scope(s)})}/>}
    <>
      <div className="composer" onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()}} onDrop={uploads.drop}>
        <input type="file" hidden multiple ref={uploads.picker} onChange={e=>{uploads.apply(Array.from(e.target.files));e.target.value=''}}/>
        <MediaTags media={media} localArtwork={localArtwork} localMaterial={localMaterial} preview={uploads.preview} remove={uploads.remove} busy={uploads.busy} vision={visionFor(provider,model,effort.meta)}/>
        {!!tips.length&&<div className="fileTags"><small>可复用技能</small>{tips.map(r=><button className="fileTag" key={r.id} title={r.description} onClick={()=>M({type:'ext',name:r.name})}><I icon={Puzzle} size={14}/><span className="truncate">{r.name}</span></button>)}</div>}
        {!!files.length&&<div className="fileTags">{files.map(f=><span className="fileTag" key={f} title={f}><I icon={FileText} size={14}/><span className={previewable(f)?"truncate docRef":"truncate"} onClick={()=>peek(f)}>{basename(f)}</span><IconBtn icon={X} size={13} disabled={uploads.busy} label={'取消引用 '+f} onClick={()=>F(files.filter(v=>v!==f))}/></span>)}</div>}
        {!!chosen.length&&<div className="fileTags">{chosen.map(x=><span className="fileTag warm" key={x.id}><I icon={Puzzle} size={14}/><span className="truncate">{x.name}</span><IconBtn icon={X} size={13} label={'移除 '+x.name} onClick={()=>C(chosen.filter(v=>v.id!==x.id))}/></span>)}</div>}
        {omitMemory&&<div className="fileTags"><button className="fileTag warm" onClick={()=>hideTurn(false)}
          title="保留聊天记录，跳过自动摘要和后续模型上下文"><I icon={ShieldHalf} size={14}/>本轮不计入记忆<I icon={X} size={13}/></button></div>}
        <DraftLink key={draftKey} root={s.project} thread={s.chat} owner={writeSlot} value={draft} edit={D} omitMemory={omitMemory} hide={hideTurn}/>
        <DictationStatus live={dictating}/>
        {screenOffer?.entry===entry&&screenOffer.key===draftKey&&!s.computerActive&&!locked&&<div className="fileTags">
          <button type="button" className="fileTag warm" onClick={sendWithDesktop} disabled={starting||submitting||!!dictating} title={tr('常规操作自动执行，涉及提交或覆盖时会再核对。')}>
            <I icon={Monitor} size={14}/>{tr('开启 Skymouse 并发送')}
          </button>
          <IconBtn icon={X} size={14} label={tr('关闭')} onClick={()=>offerScreen(null)}/>
        </div>}
        {offlineSlide&&<div className="rOffline"><FileText size={14}/><span>{tr('仅在本机预览，保留草稿，不发送。')}</span></div>}
        <textarea onPaste={uploads.paste} ref={area} value={draft} readOnly={!!takingDraft&&takingDraft===draftKey} rows={1} onChange={e=>D(e.target.value)}
          aria-label="输入任务" maxLength={64000} spellCheck={false}
          placeholder={suggestion?tr('按 Tab 填入')+' · '+suggestion:locked?'写补充指令，可插入当前任务或排队发送…':current?'继续提问或补充要求…':'描述你想完成的任务，或添加文件作为参考…'}
          onCompositionStart={()=>{ignoreEnter.current=true}} onCompositionEnd={()=>{setTimeout(()=>{ignoreEnter.current=false},45)}}
          onKeyDown={e=>{
            if(e.defaultPrevented||e.nativeEvent.isComposing||ignoreEnter.current||e.keyCode===229||e.shiftKey)return
            if(e.key==='Tab'&&suggestion&&!e.altKey&&!e.ctrlKey&&!e.metaKey){e.preventDefault();D(suggestion)}
            if(e.key==='Enter'){e.preventDefault();if(!e.repeat)send()}
          }}/>
        <div className="toolsbar">
          {locked?<IconBtn icon={ShieldHalf} size={18} label="本轮不计入记忆" aria-pressed={omitMemory}
            onClick={()=>hideTurn(v=>!v)}/>:<IconBtn icon={Plus} size={20} className="add" label="添加附件" disabled={uploads.busy} onClick={menu('attachments')}/>}
          <IconBtn icon={Puzzle} size={17} className="attachSkill" label="引用插件或技能" onClick={()=>M({type:'ext'})}/>
          <button className="control permission" title="任务权限" onClick={menu('mode')}><I icon={level[1]}/>{level[2]}{grants.length>0&&' +'+grants.length}<I icon={ChevronDown} size={13}/></button>
          <div className="spacer"/>
          {locked&&draft.trim()?<>
            <button className="control" title="当前工具结束后应用新指令" disabled={submitting} onClick={()=>follow('insert')}><I icon={CornerUpRight}/>插入</button>
            <button className="control" title="排到下一轮 · Enter" disabled={submitting} onClick={()=>follow('queue')}><I icon={ListPlus}/>排队</button>
          </>:<>
          <button className="control effort" aria-label="思考模式" title="思考模式" disabled={locked} onClick={menu('effort')}>
            <I icon={Brain} size={16}/><span className="levelTitle">思考 · </span>{effortLabels[effort.value]||effort.value}<I icon={ChevronDown} size={13}/></button>
          <button className="control model" title={'切换模型 · '+model} aria-label="切换模型" disabled={locked} onClick={menu('model')}>
            <Logo id={provider}/><span className="truncate">{local&&!connected?tr('选择模型'):displayModel(model,effort.meta)}</span><I icon={ChevronDown} size={14}/></button>
          </>}
          <DraftMic key={draftKey+model} s={s} draft={draft} edit={D} live={dictating} update={dictate} blocked={!!modal||submitting} configure={()=>settings('voice')} notify={notify}/>
          {locked?<button className="send" aria-label={s.pending.length?'终止本轮':'停止任务'} title="停止本轮和所有子 Agent" onClick={()=>act('stop',{id:s.chat})}><Square size={12} fill="currentColor"/></button>:
            offlineSlide?<button className="send" aria-label={tr('在本机预览')} title={tr('在本机预览')+' · Enter'} onClick={()=>send()} disabled={submitting}><FileText size={18}/></button>:
            <button className="send" aria-label="发送" title="发送 · Enter" aria-busy={submitting} disabled={!!dictating||submitting||!draft.trim()||uploads.busy} onClick={()=>send()}>{submitting?<LoaderCircle size={17} className="spin"/>:<ArrowUp size={20} strokeWidth={2.4}/>}</button>}
        </div>
      </div>
      <div className="context">
        <button title={project} className="control" onClick={menu('folder')} onContextMenu={projectMenu}><I icon={Folder} size={15}/><span className="truncate">{projectName(s)}</span><I icon={ChevronDown} size={12}/></button>
        <i/>
        <button className={'control '+(!connected?'warm':'')} disabled={locked} title={provider==='relay'&&s.relay||local&&s.localService?.url||providers[provider].endpoint} onClick={()=>connect(provider)}><I icon={local?Monitor:Cloud} size={15}/>{connected?(local?'本机接口':providers[provider].brand+' API'):status(s,provider)}</button>
        <span className="spacer"/>
        <IconBtn icon={GoalIcon} label="目标模式" size={16} onClick={openGoal}/>
        <button className="control roomEntry" aria-label={locked?'语音对话':'通话'} title="语音对话" disabled={!!dictating||submitting} onClick={()=>M({type:'voiceRoom',key:draftKey})}>
          <PhoneCall size={15} aria-hidden="true"/><span className="hideTiny">通话</span>
        </button>
        <IconBtn icon={MessagesSquare} label="引用其他对话" size={15} onClick={()=>M({type:'share'})}/>
        {team.enabled&&!locked&&<button className={'control '+(/^\/(?:team|分工) /.test(draft)?'warm':'')} title="要求主 Agent 先分派子任务"
          onClick={()=>{D(v=>/^\/(?:team|分工) /.test(v)?v.slice(v.indexOf(' ')+1):(!s.language||s.language==='zh-CN'?'/分工 ':'/team ')+v);focus()}}>先分工</button>}
        <button className={'control '+(team.enabled?'warm':'')} title="Agent 协作" onClick={()=>settings('team')}><I icon={Users} size={15}/>{team.enabled&&team.cross&&<Logo id={team.provider}/>}<span className="hideTiny">{team.enabled?'协作 · '+team.limit:'协作'}</span></button>
        <button className="control" title={'上下文估算 · '+growth.used.toLocaleString()+' / '+growth.size.toLocaleString()} aria-label="查看上下文" onClick={()=>settings('memory')}><I icon={CircleGauge} size={15}/>{growth.percent}%</button>
      </div>
    </>
  </div>
  const rows=agentRows(current)
  function showAgents(key=null,turn=null){
    chooseAgent({chat:s.chat,key,turn})
    showPane('workers')
  }
  const closeAgents=()=>showPane(code?'agent':'')
  const agentPanel=<Agents key={s.chat} s={s} rows={rows} act={act} selection={selection} select={showAgents} settings={()=>settings('team')} close={closeAgents}/>
  const agentButton=<button className={'agentCounter '+(rows.active.length?'live ':'')+(pane==='workers'?'sel':'')} aria-label="子 Agent"
    title={tr('子 Agent')+' · '+tr('活跃')+' '+rows.active.length+' / '+rows.total}
    onClick={()=>pane==='workers'?closeAgents():showAgents()}>
    <I icon={Users} size={16}/>{rows.total>0&&<><i/>{rows.active.length}/{rows.total}</>}
  </button>
  const agent=<div className="stage">
          {s.unavailableChats>0&&<div className="fine" role="status" style={{padding:'8px 16px',background:'var(--card)',borderBottom:'1px solid var(--line)'}}>
            {s.unavailableChats} · {tr('部分对话无法读取，已保留原件。检查备份后可重启重试。')}{' '}
            <button className="inline" onClick={()=>act('showUnavailable')}>在文件夹中显示</button>
          </div>}
          {current?<><Chat previewMedia={uploads.preview} showAgents={showAgents} onPlan={async()=>{if(await act('mode',{id:'review'}))append('按上面的方案执行，完成后核对验收标准。')}} peek={peek} learn={t=>M({type:'learn',t})} s={s} locked={locked} edit={edit} act={act} settings={settings} notify={notify}/><div className="dock">{compose}</div></>:
            code?<><div className="agentWelcome"><MessageCircle size={26} strokeWidth={1.35}/><h3>项目助手</h3><p>询问代码、规划改动或交给 Agent 执行。</p>
              {suggestions.map(([Icon,t,text])=><button key={t} onClick={()=>{D(tr(text));focus()}}><Icon size={15}/>{t}</button>)}
            </div><div className="dock">{compose}</div></>:<section className="welcome"><div className="start">
              <button className="heroCat" aria-label={petTitle} title={petTitle} onClick={()=>act('quick')}><img className="heroMark" alt="" src={portrait(leadFor(s).avatar)}/></button><h1>今天想做点什么？</h1>
              {compose}
              <div className="suggestions">{suggestions.map(([icon,title,text],i)=>
                <button key={i} onClick={()=>{D(tr(text));focus()}}><I icon={icon} size={16}/>{title}</button>)}</div>
            </div></section>}
        </div>
  const customFrame=s.os!=='macOS'
  const winControls=customFrame?<div className="winControls" aria-label="窗口控制">
    <button title="最小化" aria-label="最小化" onClick={()=>act('window',{action:'minimize'})}><I icon={Minus} size={16}/></button>
    <button title="最大化或还原" aria-label="最大化或还原" onClick={()=>act('window',{action:'maximize'})}><I icon={Square} size={12}/></button>
    <button className="close" title="关闭" aria-label="关闭" onClick={()=>act('window',{action:'close'})}><I icon={X} size={16}/></button>
  </div>:null
  return <div className={'shell '+(s.glass?'glass ':'')+(side?'hasSide ':'')+(overlay?'navOverlay ':'')+(panel?'hasPanel ':'')+(code?'coding':'')}>
    {winControls}
    <div className="brandIntro" aria-hidden="true" onAnimationEnd={e=>{if(e.target===e.currentTarget)e.target.style.display='none'}}><img alt="" src="./xiaohong.webp"/><strong>TechCode</strong></div>
    {code?<Editor key={project} {...{s,project,activeTab,picked,diagnose,act,add,notify,dirty,locked,agent,agentPanel,agentButton,showCode,pane,showPane,webAlive,peek,docPane,projectMenu,modal:M}}/>:<>
      {overlay&&<div className="drawerShade" aria-hidden="true" onClick={toggleNav}/>}
    {side&&<Sidebar {...{s,act,modal:M,menu,connect,hide:toggleNav,starting,startDesktop}}/>}
    <main inert={overlay}>
      <div className="captionSurface"><header className="topbar drag" onDoubleClick={e=>{if(customFrame&&!e.target.closest('button'))act('window',{action:'maximize'})}}>
        {!side&&<><IconBtn icon={PanelLeft} label="展开侧栏" className="reopenNav" onClick={toggleNav}/><IconBtn icon={SquarePen} label="新建对话" onClick={()=>act('new')}/></>}
        <div className="modebar"><button aria-label="对话模式" className={code?'':'current'} onClick={()=>showCode(false)}><MessageCircle size={14}/>对话</button>
          <button aria-label="代码模式" className={code?'current':''} onClick={()=>showCode(true)}><CodeXml size={15}/>代码{unsaved>0&&<i title={unsaved+' 个文件未保存'}/>}</button></div>
        <button title={project} className="crumb truncate" onClick={menu('folder')} onContextMenu={projectMenu}>{projectName(s)}</button>
        <I icon={ChevronRight} size={13}/>
        <b className="truncate">{current?.title||'新对话'}</b>
        <div className="spacer"/>
        {s.phoneWork&&s.phoneWork.state!=='requested'&&<IconBtn icon={Smartphone} label="撤销本次手机授权" className="sel" onClick={()=>act('mobileWorkDecision',{id:s.phoneWork.id,revoke:true})}/>}
        {s.pool.length>0&&<button title={s.pool.find(j=>j.id===s.chat)?.reason||tr('任务队列')} className={'queueFlag '+(approvals.length?'warm':'')} onClick={()=>M({type:'queue'})}><I icon={approvals.length?ShieldCheck:ListChecks} size={15}/>{approvals.length?approvals.length+' 项待确认':s.pool.length+' 个任务'}</button>}
        <IconBtn icon={PawPrint} label="打开快捷对话" onClick={()=>act('quick')}/>
        {agentButton}
        {doc&&<IconBtn icon={FileText} label="最近预览" onClick={()=>showPane(pane==='docs'?'':'docs')}/>}
        <IconBtn icon={Globe} label="TechCode 浏览器" className={pane==='web'?'sel':webAlive?'liveWeb':''} onClick={()=>pane==='web'?AUX(''):act('browser')}/>
        <IconBtn icon={FolderOpen} label="在资源管理器中打开" onClick={()=>act('explore')}/>
        <IconBtn icon={Terminal} label="打开终端" className={pane==='terminal'?'sel':''} onClick={toggleTerminal}/>
        <IconBtn icon={PanelRight} label="项目文件与改动" className={panel?'sel':''} onClick={()=>{AUX('');R(!panel)}}/>
      </header></div>
      {s.computerActive&&<WindowSession sharePhone={shareId=>act('computer',{kind:'sharePhone',shareId})} mic={<DraftMic localScreen key={draftKey+model} s={s} draft={draft} edit={D} live={dictating} update={dictate} blocked={!!modal||submitting} configure={()=>settings('voice')} notify={notify}/>} session={s.computerActive} stop={()=>act('computer',{kind:'stop'})}/>}
      <div className="body">
        {agent}
        {['web','docs','workers','terminal'].includes(pane)&&<><Split name="右侧宽度" resize={dx=>WW(w=>Math.min(innerWidth*.76,Math.max(310,w-dx)))}/><aside className="webDock" style={{width:pane==='docs'?Math.max(webWidth,innerWidth*.43):webWidth}}>{pane==='docs'?docPane:pane==='workers'?agentPanel:pane==='terminal'?<TerminalPane key={project} s={s} notify={notify} hide={()=>AUX('')}/>:<Web hide={()=>AUX('')} connect={s.computerEnabled?startDesktop:null}/>}</aside></>}
        {panel&&<Panel key={project} s={s} peek={peek} add={add} close={()=>R(false)} act={act}/>}
      </div>
    </main></>}
    {!modal&&!pop&&s.phoneWork?.state==='requested'&&<WorkRequest key={s.phoneWork.id} row={s.phoneWork} act={act}/>}
    {pop&&<Pop item={pop} close={()=>P(null)}>
      {["attachments","sites"].includes(pop.type)&&<AddMenu {...{s,act,P,M,pop,uploads,omitMemory,hideTurn,draftKey}}/>}
      {pop.type==='model'&&(pop.pick?<ModelList s={s} id={pop.pick} choose={changeModel} back={()=>P({...pop,pick:null})}/>:<>
        <div className="popTitle">切换模型</div>
        {Object.keys(providers).map(id=><div key={id} className={'serviceOption '+(provider===id?'picked':'')}><button className="popOption" onClick={()=>changeModel(id)}>
          <Logo id={id} large/><span><b>{providers[id].title}</b><small className="truncate">{id==='local'&&!s.local.includes(models[id])?'':models[id]}</small></span>
          {id===provider?<I icon={Check} size={16}/>:<small>{status(s,id)}</small>}
        </button><IconBtn icon={ChevronRight} label={providers[id].title+' 模型列表'} onClick={()=>P({...pop,pick:id})}/></div>)}
        <hr/>{menuAction(SlidersHorizontal,'配置模型与密钥',()=>connect(provider))}
        {current&&<div className="popNote">更换服务商时可选择交接对话或新开对话</div>}
      </>)}
      {pop.type==='effort'&&<EffortSlider key={draftKey+model+effort.list.join('/')} {...effort} model={displayModel(model,effort.meta)}
        models={()=>P({...pop,type:'model'})} save={value=>!locked&&act('effort',{scope:scope(s),value})}/>}
      {pop.type==='mode'&&<><div className="popTitle">当前对话的权限</div>
        {levels.map(([id,icon,label,details])=><button className="popOption" key={id} aria-pressed={access===id} onClick={()=>{
          if(id==='full'){P(null);M({type:'trust',scope:scope(s),extended:true})}
          else act('mode',{id:id==='read'?'read':'review',access:id==='read'?'ask':id})
        }}><I icon={icon}/><span><b>{label}</b><small>{details}</small></span>{access===id&&<I icon={Check} size={15}/>}</button>)}
        <hr/>{menuAction(BookOpen,'本轮只读规划  /plan',()=>{P(null);D(v=>v.startsWith('/plan ')?v:'/plan '+v);focus()})}
        <hr/>{menuAction(SlidersHorizontal,'始终允许与提问选项',()=>settings('policy'))}</>}
      {pop.type==='folder'&&<>
        <div className="popTitle">对话位置</div>
        <button onClick={()=>s.standalone?P(null):act('new')}><I icon={MessageCircle}/><span>独立对话</span>{s.standalone&&<I icon={Check} size={15}/>}</button>
        {[s.defaultProject,...s.projects.filter(p=>p!==s.defaultProject)].map(p=><button key={p} onClick={()=>project===p?P(null):act('project',{path:p})} title={p}>
          <I icon={Folder} size={16}/><span className="truncate">{projectName(s,p)}</span>{p===s.defaultProject&&<small>默认</small>}{project===p&&<I icon={Check} size={15}/>}
        </button>)}
        <hr/>{menuAction(Plus,'创建项目',()=>{P(null);M({type:'group'})})}
        {menuAction(FolderPlus,'打开其他项目',()=>act('project'))}
        {menuAction(Settings,'工作目录',()=>{P(null);M({type:'projectSettings',project})})}
      </>}
      {pop.type==='sideSort'&&<>
        {menuAction(s.sideManual?Clock:Check,'最近活动',()=>act('sideSort',{manual:false}))}
        {menuAction(s.sideManual?Check:ArrowDownUp,'手动排序',()=>act('sideSort',{manual:true}))}
        <div className="popNote wrap">在同一分组内拖动，或按 Alt + ↑ / ↓ 调整顺序。</div>
      </>}
      {pop.type==='actions'&&<>
        <div className="popNote wrap">{pop.project}</div>
        {menuAction(SquarePen,'新对话',()=>act('project',{path:pop.project}))}
        {menuAction(Pencil,'重命名项目',()=>{M({type:'rename',path:pop.project,title:projectName(s,pop.project)});P(null)})}
        {menuAction(Settings,'项目设置',()=>{M({type:'projectSettings',project:pop.project});P(null)})}
        {menuAction(Pin,s.pins?.[pop.project]?'取消置顶项目':'置顶项目',()=>act('pinProject',{path:pop.project}))}
        {menuAction(Brain,'项目记忆',async()=>{const path=pop.project;if(project===path||await act('project',{path}))settings('memory')})}
        {menuAction(FolderMinus,'从侧栏移除',()=>act('hideProject',{path:pop.project}))}
        <hr/>{menuAction(Trash2,'删除项目',async()=>{
          const target=await act('projectDeletePreview',{path:pop.project})
          if(target)M({type:'projectDelete',target,clearMemory:false})
        },{className:'danger'})}
      </>}
      {pop.type==='row'&&<>
        {menuAction(Pencil,'重命名',()=>{M({type:'rename',c:pop.c});P(null)})}
        {pop.c.standalone?menuAction(pop.c.pinned?PinOff:Pin,pop.c.pinned?'取消置顶':'置顶',()=>act('manage',{type:'pin',id:pop.c.id})):
          menuAction(Pin,s.pins?.[pop.c.project]?'取消置顶项目':'置顶项目',()=>act('pinProject',{path:pop.c.project}))}
        {menuAction(Mail,pop.c.unread?'标记为已读':'标记为未读',()=>act('manage',{type:'unread',value:!pop.c.unread,id:pop.c.id}))}
        {menuAction(GitBranch,'创建对话分支',()=>act('manage',{type:'fork',id:pop.c.id}))}
        {menuAction(Copy,'复制标题',()=>act('copy',{text:pop.c.title}))}
        <div className="popTitle truncate" title={pop.c.project}>{pop.c.standalone?'独立对话':'所属项目 · '+projectName(s,pop.c.project)}</div>
        {!pop.c.standalone&&menuAction(FolderMinus,'移出项目',()=>{M({type:'detach',c:pop.c});P(null)})}
        {menuAction(FolderInput,pop.c.standalone?'加入项目或新建项目':'移至其他项目',()=>{M({type:'group',c:pop.c});P(null)})}
        {menuAction(CalendarClock,'为此对话定时',()=>{M({type:'timed',initial:{config:{chat:pop.c.id,project:pop.c.project,provider:pop.c.provider}}});P(null)})}
        {pop.c.id!==s.chat&&menuAction(MessagesSquare,'引用到当前对话',()=>{M({type:'share',c:pop.c});P(null)})}
        {menuAction(Archive,'归档',async()=>{if(await act('manage',{type:'archive',id:pop.c.id}))notify('已归档')})}
        <hr/>{menuAction(Trash2,'移到回收站',async()=>{
          const target=await act('manage',{type:'trashPreview',id:pop.c.id})
          if(target)M({type:'trash',target})
        },{className:'danger'})}
      </>}
    </Pop>}
    {modal?.type==='projectDelete'&&<Dialog title="删除项目？" close={closeModal} styleName="choice">
      <b className="wrap">{projectName(s,modal.target.path)}</b>
      <p className="pathLine">{modal.target.path}</p>
      <p>对话总数 {modal.target.count} · {tr('已归档')} {modal.target.archived}</p><p>全部对话和自动记忆将移到 TechCode 回收站。磁盘文件保留。</p>
      {modal.target.hasMemory&&<label className="toggle"><input type="checkbox" checked={modal.clearMemory} onChange={e=>M({...modal,clearMemory:e.target.checked})}/>同时清除手写项目记忆（不可恢复，默认保留）</label>}
      <div className="actionrow"><button className="btn" autoFocus onClick={closeModal}>取消</button>
        <button className="btn danger" onClick={async()=>{if(await act('projectDelete',{...modal.target,clearMemory:modal.clearMemory})){closeModal();notify('已删除项目，磁盘文件已保留')}}}>删除项目</button></div>
    </Dialog>}
    {modal?.type==='recycle'&&<RecycleDialog s={s} close={closeModal} act={act}/>}
    {modal?.type==='archive'&&<Archived s={s} close={closeModal} act={act}/>}
    {modal?.type==='computer'&&<ComputerPanel s={s} close={closeModal} act={act}
      request={modal.request} sendConnected={modal.prompt===draft.trim()&&modal.draftKey===draftKey&&!locked?
        token=>send(undefined,token):undefined}/>}
    {modal?.type==='whatsNew'&&<WhatsNew close={closeModal} go={M} computer={s.computerEnabled} startDesktop={()=>{closeModal();startDesktop()}}
      openGoal={()=>M({type:'goal',preferred:'persistent'})}/>}
    {modal?.type==='upgrade'&&<Upgrade s={s} confirm={modal.confirm} issue={modal.installIssue} close={closeModal} act={act}/>}
    {modal?.type==='detach'&&<Dialog title="移出项目" close={closeModal} styleName="choice">
      <b className="wrap">{modal.c.title}</b><p>对话将出现在「最近对话」，使用新的独立工作目录。保留历史和对话记忆，不再加载项目记忆。原文件留在原处。</p>
      <div className="actionrow"><button className="btn" autoFocus onClick={closeModal}>取消</button><button className="btn primary" onClick={async()=>{if(await act('group',{id:modal.c.id,detach:true}))closeModal()}}>移出项目</button></div>
    </Dialog>}
    {modal?.type==='grant'&&<Dialog title="记住本对话的授权" close={closeModal} styleName="choice grants">
      <div className="grantsCopy">
        {!modal.request.method&&(modal.request.tool==='Search'?<p>只记住本对话中相同的搜索引擎和关键词。</p>:<p>仅允许此目录下完全相同的命令或文件改动。可在权限设置中撤销。</p>)}
        {modal.request.tool==='Bash'&&<p className="warm">命令将以当前 Windows 账户权限运行，可能访问项目外的文件或网络。</p>}
        <p className="pathLine">{modal.scope.project}</p>
        <pre className="subject">{modal.request.summary}</pre>
        {modal.request.roots?.map((root,i)=><p key={i} className="pathLine">{root}</p>)}
        {modal.request.method&&<p className="fine">允许此 MCP 方法在本对话中使用不同参数，可能修改外部资料。插件仍须逐轮启动确认。</p>}
        {!modal.request.method&&!modal.request.linked&&modal.request.tool!=='Search'&&<button className="link danger" onClick={()=>M({...modal,type:'trust',extended:true})}>本对话始终允许文件和命令…</button>}
      </div>
      <div className="actionrow"><button className="btn" autoFocus onClick={closeModal}>取消</button>
        <button className="btn primary" onClick={async()=>{if(await act('permission',{...modal.request,yes:true,grant:'exact',scope:modal.scope}))closeModal()}}>始终允许此操作</button>
      </div>
    </Dialog>}
    {modal?.type==='handoff'&&<Dialog title="交接当前对话？" close={closeModal} styleName="choice">
      <p>{tr('仅带入最近 8 轮内可交接的文字、对话记忆、角色名与任务摘要。附件、工具原文和授权留在原对话。')}</p>
      <p className="split"><b>{providers[modal.id].title}</b><code>{modal.model}</code></p>
      <p className="pathLine">{modal.bound.project}</p>
      <p className="fine">{tr('交接轮数')} {modal.card.count} · {tr('历史文件回执')} {modal.card.verified}</p>
      {modal.card.unknown&&<p className="notice">{tr('操作结果待核对。请先检查文件或目标应用，再决定是否重试。')}</p>}
      <p className="fine">新对话从「逐项确认」权限开始，避免把完全访问直接交给另一个服务商。交接会向新平台发送这些对话内容，云端可能另行计费。</p>
      <div className="actionrow"><button className="btn" autoFocus onClick={async()=>{if(await act('select',{id:modal.id,model:modal.model,scope:modal.bound}))closeModal()}}>新开空对话</button>
        <button className="btn primary" disabled={!modal.card.count} onClick={async()=>{if(await act('handoff',{id:modal.id,model:modal.model,scope:modal.bound,stamp:modal.card.stamp}))closeModal()}}>交接并继续</button></div>
    </Dialog>}
    {modal?.type==='trust'&&<Dialog title="为当前对话开启完全访问？" close={closeModal} styleName="choice">
      <p>主 Agent 可以直接改写文件、运行当前 Windows 账户有权执行的命令，并在浏览器和已连接的窗口中操作。命令没有沙箱，能访问工作目录外的文件和网络，可能造成资料泄露或丢失。</p>
      <p className="pathLine">{s.project}</p><p className="fine">仅在信任模型和任务资料时启用。当前对话会记住此选择，可随时在权限菜单中撤销。连接窗口或共享整屏后，默认自动批准本轮所选范围内的常规操作，可在连接面板关闭。复制、保存快捷键及插件安装等仍需确认。</p>
      {!modal.request&&<label><input type="checkbox" checked={modal.extended!==false} onChange={e=>M({...modal,extended:e.target.checked})}/>同时授权子 Agent 写入已分配文件，并允许写入当前关联目录</label>}
      {modal.extended&&<div className="fine"><p>子 Agent 可修改明确分配的主目录普通文件。主 Agent 可写入下列关联目录的普通文件，命令无需再次确认。MCP 方法可在调用时单独授权。</p>
        {(s.folders?.[s.project]||[]).map(f=><div className="pathLine" key={f}>{f}</div>)}</div>}
      <div className="actionrow"><button className="btn" autoFocus onClick={closeModal}>取消</button><button className="btn primary" onClick={async()=>{
        const auth={trust:true,scope:modal.scope,extended:!!modal.extended}
        const ok=modal.request?await act('permission',{...modal.request,...auth,yes:true,grant:'full'}):await act('mode',{...auth,id:'review',access:'full'})
        if(ok)closeModal()
      }}>开启完全访问</button></div>
    </Dialog>}
    {modal?.type==='connect'&&<Connections s={s} initial={modal.id} close={closeModal} sync={S} notify={notify}/>}
    {modal?.type==='pref'&&<Studio levels={levels} access={access} trust={()=>M({type:'trust',scope:scope(s)})} tab={modal.tab} s={s} draft={draft} close={closeModal} theme={theme} connect={connect} notify={notify} act={act}/>}
    {modal?.type==='voiceRoom'&&modal.key===draftKey&&<VoiceRoom s={s} locked={locked} close={closeModal}
      add={text=>{
        if(!append(text))return false
        hideTurn(true)
        return true
      }}/>}
    {modal?.type==='help'&&<Help initial={modal.guide} go={M} s={s} close={closeModal} act={act}/>}
    {modal?.type==='workshop'&&<Workshop s={s} act={act} notify={notify} close={closeModal}/>}
    {modal?.type==='learn'&&<Learn key={s.chat+modal.t.id} {...{s,act,append,notify,close:closeModal,t:modal.t}}/>}
    {modal?.type==='media'&&modal.key===draftKey&&<MediaPreview {...{modal,uploads,locked,close:closeModal}}/>}
    {modal?.type==='share'&&<Share {...{s,act,append,notify,close:closeModal,c:modal.c}}/>}
    {modal?.type==='goal'&&<GoalDialog key={s.chat} {...{s,act,locked,draft:modal.instruction??draft,preferred:modal.preferred,turn:turnGoal,start:async goal=>{if(await send(goal))closeModal()},close:closeModal}}/>}
    {modal?.type==='projectSettings'&&<FolderDialog s={s} project={modal.project} act={act} close={closeModal}/>}
    {modal?.type==='group'&&<Group {...{s,act,close:closeModal,c:modal.c}}/>}
    {modal?.type==='timed'&&<Timetable initial={modal.initial} s={s} act={act} close={closeModal}/>}
    {modal?.type==='ext'&&<Extensions go={M} initial={modal.name} s={s} act={act} chosen={chosen} onChange={C} close={closeModal} notify={notify}/>}
    {modal?.type==='queueEdit'&&<Dialog title="编辑" close={closeModal} styleName="rename">
      <textarea className="queueEdit" autoFocus onKeyDown={e=>{
        if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.nativeEvent.isComposing&&!e.repeat){
          e.preventDefault();saveQueueEdit()
        }
      }} value={modal.text} maxLength={24000} onChange={e=>M({...modal,text:e.target.value})}/>
      <footer><button className="btn" onClick={closeModal}>取消</button>
        <button className="btn primary" disabled={!modal.text.trim()} onClick={saveQueueEdit}>保存</button></footer>
    </Dialog>}
    {modal?.type==='queue'&&<Queue s={s} act={act} close={closeModal}/>}
    {modal?.type==='search'&&<SearchDialog s={s} close={closeModal} act={act} workspace={code?project:undefined}/>}
    {modal?.type==='rename'&&<Dialog title={modal.path?'重命名项目':'重命名对话'} styleName="rename" close={closeModal}>
      <form onSubmit={async e=>{
        e.preventDefault()
        const title=e.currentTarget.elements.title.value.trim()
        if(!title){notify('请输入名称');return}
        const saved=modal.path?await act('renameProject',{path:modal.path,title}):await act('manage',{type:'rename',id:modal.c.id,title})
        if(saved)closeModal()
      }}>
        <div className="inputField"><input name="title" aria-label={modal.path?'项目名称':'对话标题'} defaultValue={modal.path?modal.title:modal.c.title} required maxLength={100} autoFocus onFocus={e=>e.target.select()}/></div>
        {modal.path&&<p className="pathLine">{modal.path}</p>}
        <p className="fine">{modal.path?'文件夹和路径保持不变。':''}保存后，AI 不会再修改这个名称。</p>
        <div className="actionrow"><button type="button" className="btn" onClick={closeModal}>取消</button><button type="submit" className="btn primary">保存</button></div>
      </form></Dialog>}
    {modal?.type==='exit'&&<ExitDialog key={modal.request.token} request={modal.request} close={closeModal} notify={notify}/>}
    {modal?.type==='trash'&&<Dialog title="将此对话移到回收站？" styleName="rename" close={closeModal}>
      <div style={{marginTop:16,padding:'13px 15px',borderRadius:12,background:'var(--nav)',overflowWrap:'anywhere'}}>
        <b>{modal.target.title}</b>
        <div className="fine" title={modal.target.project}>{modal.target.standalone?'独立对话':projectName(s,modal.target.project)}</div>
      </div>
      <p>对话、专属记忆和附件将移至 TechCode 回收站，可随时恢复。</p>
      <p>{modal.target.cleanup?tr('将尝试清理此对话专用的空目录。'):tr('工作目录和项目文件会保留。')}</p>
      <small className="pathLine">{modal.target.project}</small>
      {modal.target.linked>0&&<p className="fine danger">有 {modal.target.linked} 项定时任务关联此对话。移走后，需要重新选择对话才能运行。</p>}
      <div className="actionrow">
        <button type="button" className="btn" onClick={closeModal} autoFocus>取消</button>
        <button type="button" className="btn danger" style={{borderColor:'var(--red)'}} onClick={async()=>{
          const {id,token}=modal.target
          closeModal()
          if(await act('manage',{type:'delete',id,token})){writeSlot({type:'drop',key:id});uploads.clear(id);notify('已移到回收站')}
        }}><I icon={Trash2} size={15}/>移到回收站</button>
      </div>
    </Dialog>}
    {toast&&<div role="status" className="toast">{toast}</div>}
  </div>
}
createRoot(document.getElementById('app')).render(location.protocol==='file:'&&location.hash==='#offline-history'?<HistoryView/>:<App/>)
