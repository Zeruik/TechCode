import {useEffect,useState,useRef,useLayoutEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {PanelLeft,PanelRight,PanelLeftClose,SquarePen,Search,Settings,Plus,Folder,FolderOpen,FolderPlus,MoreHorizontal,
  ChevronRight,ChevronDown,Check,X,ArrowUp,ShieldCheck,BookOpen,Paperclip,FileText,FileCode2,Monitor,Cloud,Pin,PinOff,
  Unplug,Pencil,Trash2,SlidersHorizontal,Shield,CodeXml,ScanSearch,Blocks,Layers3,ArrowUpRight,Clock,MessageCircle,LoaderCircle,
  Terminal,Sun,Moon,FolderMinus,Command,RefreshCw,Square,CornerDownLeft} from 'lucide-react'
import {Puzzle,ListChecks,Brain,Hourglass,PawPrint,Globe,Users,CalendarClock,ChartColumn,ListPlus,CornerUpRight,CircleGauge} from 'lucide-react'
import {scope} from './companion-state.mjs'
import {providers,modes,displayModel,effortFor,effortLabels} from './providers.mjs'
import {Queue,Extensions,ModelList,jobName} from './workspace.jsx'
import {I,Pop,Logo,IconBtn,Dialog,call,dots,basename} from './widgets.jsx'
import {Connections,status} from './settings.jsx'
import {Studio,Timetable,capacity} from './studio.jsx'
import {policyFor,teamFor,portrait,leadFor} from './team.mjs'
import {MicButton} from './voice-ui.jsx'
import {Chat,Approval} from './chat.jsx'
import {Panel} from './panel.jsx'
import {Editor} from './ide.jsx'
import './style.css'
import './studio.css'
import './ide.css'

function ago(at){
  const days=(Date.now()-at)/86400000
  return days<1/1440?'刚刚':days<1/24?Math.floor(days*1440)+' 分':days<1?Math.floor(days*24)+' 时':days<7?Math.floor(days)+' 天':new Date(at).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})
}
const suggestions=[
  [Blocks,'创建应用','帮我在当前文件夹里创建一个小应用。先和我确认功能和技术方案。'],
  [CodeXml,'编写脚本','帮我写一个 Python 脚本，完成以下任务：\n'],
  [ScanSearch,'理解项目','请查看这个项目的目录结构，解释主要模块的职责，告诉我从哪里开始阅读代码。']
]
function Sidebar({s,act,modal,menu,hide,connect}){
  const [fold,F]=useState({})
  const [all,A]=useState({})
  useEffect(()=>F(old=>({...old,[s.project]:false})),[s.project,s.chat])
  function chats(list,group){
    return <>
      {(all[group]?list:list.slice(0,8)).map(c=><div key={c.id} className={'sRow convo '+(s.chat===c.id?'current':'')}>
        <button className="mainLink" title={c.title} onClick={()=>act('open',{id:c.id})}><span className="truncate">{c.title}</span></button>
        <span className={'age '+(s.pool.some(j=>j.id===c.id)?'warm':'')}>{jobName[s.pool.find(j=>j.id===c.id)?.status]||ago(c.updated)}</span>
        <IconBtn icon={MoreHorizontal} size={15} label="对话选项" onClick={menu('row',{c})}/>
      </div>)}
      {list.length>8&&<button className="more link" onClick={()=>A({...all,[group]:!all[group]})}>{all[group]?'收起':'显示更多'}</button>}
    </>
  }
  const pinned=s.history.filter(c=>c.pinned)
  return <aside className="sidebar">
    <div className="brand drag"><button className="brandPet" aria-label="小橘" title="与小橘对话" onClick={()=>act('quick')}><img src="./xiaoju.webp" alt=""/></button><b>TechCode</b><IconBtn icon={PanelLeftClose} label="收起侧栏" onClick={hide}/></div>
    <nav>
      <button className={!s.current?'sel':''} onClick={()=>act('new')}><I icon={SquarePen}/>新对话<kbd>Ctrl N</kbd></button>
      <button onClick={()=>modal({type:'search'})}><I icon={Search}/>搜索<kbd>Ctrl K</kbd></button>
      <button onClick={()=>connect()}><I icon={Layers3}/>模型连接</button>
      <button onClick={()=>modal({type:'ext'})}><I icon={Puzzle}/>插件与技能</button>
      <button onClick={()=>modal({type:'pref',tab:'team'})}><I icon={Users}/>Agent 协作{teamFor(s).enabled&&<span className="dot on"/>}</button>
      <button onClick={()=>modal({type:'queue'})}><I icon={ListChecks}/>任务队列{s.pool.length>0&&<kbd className="count">{s.pool.length}</kbd>}</button>
      <button onClick={()=>modal({type:'timed'})}><I icon={CalendarClock}/>定时任务</button>
    </nav>
    <div className="groups">
      {pinned.length>0&&<div className="pinned"><div className="groupLabel">置顶</div>{chats(pinned,'pin')}</div>}
      <div className="groupLabel">项目<IconBtn icon={FolderPlus} label="添加项目" size={16} onClick={()=>act('project')}/></div>
      {s.projects.map(p=>{
        const active=s.project===p,open=fold[p]===undefined?active:!fold[p]
        const recent=s.history.filter(c=>c.project===p&&!c.pinned)
        return <div key={p} className="projectGroup">
          <div className={'sRow projectLink '+(active?'active':'')}>
            <button className="mainLink" title={p} onClick={()=>active?F({...fold,[p]:open}):act('project',{path:p})}>
              <I icon={open?FolderOpen:Folder} size={18}/><span className="truncate">{basename(p)}</span>
            </button>
            <IconBtn icon={MoreHorizontal} label="项目选项" size={16} onClick={menu('actions',{project:p})}/>
            <IconBtn icon={SquarePen} label="在项目中新建对话" size={15} onClick={()=>{F({...fold,[p]:false});act('project',{path:p})}}/>
          </div>
          {open&&(recent.length?chats(recent,p):<p className="noChat">暂无对话</p>)}
        </div>
      })}
    </div>
    <div className="sidefoot">
      <button className="btnSettings" onClick={()=>modal({type:'pref'})}><I icon={Settings}/>设置</button>
      <IconBtn icon={ChartColumn} label="用量统计" onClick={()=>modal({type:'pref',tab:'usage'})}/>
      <button title={'TechCode 框架 '+s.engine} className="engine" onClick={()=>modal({type:'pref'})}><span className={s.engine?'dot on':'dot'}/>{s.engine?'v'+s.engine:'检查框架'}</button>
    </div>
  </aside>
}
function SearchDialog({s,close,act}){
  const [v,V]=useState(''),[sel,S]=useState(0)
  const rows=s.history.filter(c=>(c.title+' '+c.project).toLowerCase().includes(v.toLowerCase())).slice(0,80)
  const results=useRef()
  useEffect(()=>{results.current?.children[sel]?.scrollIntoView({block:'nearest'})},[sel])
  const choose=c=>{close();act('open',{id:c.id})}
  return <Dialog title="搜索对话" close={close} styleName="searchModal">
    <div className="inputField"><I icon={Search}/><input autoFocus value={v} placeholder="搜索对话标题或项目名称" onChange={e=>{V(e.target.value);S(0)}} onKeyDown={e=>{
      if(e.nativeEvent.isComposing||!rows.length)return
      if(e.key==='Enter')choose(rows[sel])
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();S((sel+rows.length+(e.key==='ArrowUp'?-1:1))%rows.length)}
    }}/></div>
    <div className="searchResults" ref={results}>{rows.map((r,i)=><button className={i===sel?'sel':''} key={r.id} onClick={()=>choose(r)}>
      <Logo id={r.provider}/><span className="truncate">{r.title}</span><small>{dots(basename(r.project),15)}</small>
    </button>)}{!rows.length&&<p className="empty">{s.history.length?'没有匹配的对话':'开始对话后就可以在这里搜索'}</p>}</div>
  </Dialog>
}

function App(){
  const [s,S]=useState(),[draft,D]=useState(''),[files,F]=useState([])
  const [side,L]=useState(window.innerWidth>900),[panel,R]=useState(false)
  const [modal,M]=useState(null),[pop,P]=useState(null),[toast,T]=useState(''),[bootErr,B]=useState('')
  const area=useRef(),timer=useRef(),ignoreEnter=useRef(false),sending=useRef(false)
  const [chosen,C]=useState([]),drafts=useRef(new Map()),chatRef=useRef()
  const [code,codeMode]=useState(false),[unsaved,dirty]=useState(0)
  function showCode(v){codeMode(v);L(!v);R(false);P(null)}
  const locked=['running','queued'].includes(s?.current?.turns.at(-1)?.status)
  const draftKey=s?(s.chat||s.project+'/'+s.provider):null
  chatRef.current=s?.chat
  useLayoutEffect(()=>{
    const v=drafts.current.get(draftKey)
    D(v?.draft||'');F(v?.files||[]);C(v?.chosen||[])
  },[draftKey])
  useEffect(()=>{
    if(draftKey)drafts.current.set(draftKey,{draft,files,chosen})
  },[draftKey,draft,files,chosen])
  useLayoutEffect(()=>{
    document.documentElement.dataset.theme=s?.theme||'system'
  },[s?.theme])
  const notify=m=>{clearTimeout(timer.current);T(m);timer.current=setTimeout(()=>T(''),3600)}
  const focus=()=>requestAnimationFrame(()=>area.current?.focus())
  const closeModal=()=>M(null)
  const menu=(type,extra)=>e=>P(pop?.anchor===e.currentTarget?null:{type,anchor:e.currentTarget,...extra})
  function connect(id){
    P(null)
    if(locked){notify('请先打开新对话。当前任务可继续在后台运行。');return}
    M({type:'connect',id:id||((!s.saved.openai&&s.provider==='local')?'openai':s.provider)})
  }
  function add(newfiles){
    const next=[...new Set([...files,...newfiles])]
    if(next.length>16)notify('每次最多引用 16 个文件')
    F(next.slice(0,16));focus()
  }
  async function act(op,a){
    P(null)
    try{
      const data=await call(op,a)
      if(!data)return
      if(op==='attach')add(data)
      if(op==='theme')S(prev=>({...prev,theme:data}))
      if(data.history){
        if(op==='send'||(op==='new'&&!s.chat)){drafts.current.delete(draftKey);D('');F([]);C([])}
        S(data)
        if(['send','open','project','new'].includes(op)||s.project!==data.project)focus()
        if(op==='select'&&s.provider!==data.provider&&s.current)notify('服务商已切换 · 在新对话中继续')
      }
      return data
    }catch(e){notify(e.message)}
  }
  async function follow(kind){
    if(!draft.trim())return
    if(files.length||chosen.length){notify('排队和插入仅支持文字，请先移除附件。');return}
    if(await act('follow',{id:s.chat,turn:s.current.turns.at(-1).id,text:draft.trim(),kind}))D('')
  }
  async function send(){
    if(!draft.trim()||sending.current)return
    if(locked)return follow('queue')
    if(s.provider!=='local'&&!s.saved[s.provider]){connect(s.provider);return}
    if(!s.engine){notify('请检查 TechCode 安装');M({type:'pref'});return}
    sending.current=true
    try{await act('send',{...scope(s),prompt:draft.trim(),files,extensions:chosen.map(x=>x.id)})}finally{sending.current=false}
  }
  useEffect(()=>{
    const stop=window.desktop.listen(e=>{
      if(e.type==='finished'&&e.id!==chatRef.current)notify((e.status==='done'?'已完成':e.status==='error'?'任务失败':'已停止')+' · '+dots(e.title,22))
      if(e.type==='pet-error')notify('桌宠暂时不可用，请在设置中重新开启。')
      if(e.type==='route'){
        P(null);M(e.target==='models'?{type:'connect',id:e.id}:e.target==='voice'?{type:'pref',tab:'voice'}:null)
        if(e.target==='chat')focus()
      }
      if(e.type==='sync'){P(null);M(null);S(e.info);return}
      if(e.type==='queue-error')notify('排队消息或定时任务未启动，请检查任务状态。')
      if(e.type==='resync'){S(e.info);return}
      S(prev=>{
        if(!prev)return prev
        if(e.type==='pet-options')return {...prev,pet:e.pet}
        if(e.type==='timers')return {...prev,timers:e.timers}
        if(e.type==='capacity')return {...prev,used:e.used}
        if(e.type==='status')return {...prev,engine:e.engine}
        if(e.type==='catalog')return {...prev,...e.info}
        if(e.type==='pool')return {...prev,pool:e.pool}
        if(e.type==='turn'&&e.chatId===prev.chat)
          return {...prev,current:{...prev.current,turns:[...prev.current.turns.slice(0,-1),e.turn]},pending:e.pending}
        return prev
      })
    })
    call('init').then(v=>{S(v);focus()}).catch(e=>B(e.message))
    return stop
  },[])
  useLayoutEffect(()=>{
    if(!area.current)return
    const el=area.current
    const size=()=>{el.style.height='auto';el.style.height=Math.min(window.innerHeight*0.22,Math.max(40,el.scrollHeight))+'px'}
    size();addEventListener('resize',size)
    return()=>removeEventListener('resize',size)
  },[draft,side,panel,s?.chat,Boolean(s?.pending.length)])
  useEffect(()=>{
    function key(e){
      if(e.isComposing||e.defaultPrevented||!s||e.target.closest?.('.codeSpace')&&e.key==='Escape')return
      if(e.key==='Escape'){
        if(pop){pop.anchor.focus();P(null)}
        else if(modal)closeModal()
        else if(panel)R(false)
        else if(!locked)focus()
      }
      if(e.ctrlKey&&!modal){
        const actions={'n':()=>act('new'),k:()=>M({type:'search'}),o:()=>act('project'),b:()=>L(!side),j:()=>R(!panel),',':()=>M({type:'pref'}),q:()=>act('quit')}
        if(actions[e.key.toLowerCase()]){e.preventDefault();P(null);actions[e.key.toLowerCase()]()}
      }
    }
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
  })
  if(!s)return <div className="loading">{bootErr||'正在启动…'}</div>
  const {provider,project,mode,models}=s
  const local=provider==='local',current=s.current,model=models[provider]
  const connected=local?s.local.includes(model):s.saved[provider]
  const changeModel=(id,model=models[id])=>id!=='local'&&!s.saved[id]?connect(id):act('select',{id,model})
  const effort=effortFor(s),approvals=s.pool.filter(j=>j.status==='approval')
  const policy=policyFor(s),growth=capacity(s,draft),team=teamFor(s)
  const settings=tab=>{P(null);M({type:'pref',tab})}
  const theme=t=>act('theme',{theme:t})
  const menuAction=(icon,title,fn,attrs={})=><button onClick={fn} {...attrs}><I icon={icon} size={16}/>{title}</button>
  const edit=t=>{D(t.prompt);F(t.files);C(t.extensions||[]);focus()}
  const compose=<div className={'composerWrap width '+(!current?'welcomeBox':'')}>
    {current?.followups?.length>0&&<div className="followList">{current.followups.map((q,i)=><div key={q.id}>
      <small>{locked&&!current.paused?'排队':'已暂停'} {i+1}</small><span className="truncate" title={q.text}>{q.text}</span>
      <IconBtn icon={Pencil} label="取回消息" size={14} onClick={async()=>{if(await act('follow',{id:s.chat,turn:current.turns.at(-1).id,kind:'remove',item:q.id})){D(v=>[v,q.text].filter(Boolean).join('\n'));focus()}}}/>
      <IconBtn icon={X} size={14} label="取消消息" onClick={()=>act('follow',{id:s.chat,turn:current.turns.at(-1).id,kind:'remove',item:q.id})}/>
    </div>)}</div>}
    {s.pending.length>0&&<Approval key={s.chat+'/'+s.pending[0].callId} q={s.pending[0]} chat={s.chat} turn={s.current.turns.at(-1).id} more={s.pending.length-1} act={act}/>}
    <>
      <div className="composer">
        {!!files.length&&<div className="fileTags">{files.map(f=><span className="fileTag" key={f} title={f}><I icon={FileText} size={14}/><span className="truncate">{basename(f)}</span><IconBtn icon={X} size={13} label={'取消引用 '+f} onClick={()=>F(files.filter(v=>v!==f))}/></span>)}</div>}
        {!!chosen.length&&<div className="fileTags">{chosen.map(x=><span className="fileTag warm" key={x.id}><I icon={Puzzle} size={14}/><span className="truncate">{x.name}</span><IconBtn icon={X} size={13} label={'移除 '+x.name} onClick={()=>C(chosen.filter(v=>v.id!==x.id))}/></span>)}</div>}
        <textarea ref={area} value={draft} rows={1} onChange={e=>D(e.target.value)}
          aria-label="输入任务" maxLength={64000} spellCheck={false}
          placeholder={locked?'写补充指令，可插入当前任务或排队发送…':current?'继续提问或补充要求…':'描述你想完成的任务，或添加文件作为参考…'}
          onCompositionStart={()=>{ignoreEnter.current=true}} onCompositionEnd={()=>{setTimeout(()=>{ignoreEnter.current=false},45)}}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&!ignoreEnter.current&&e.keyCode!==229){e.preventDefault();send()}}}/>
        <div className="toolsbar">
          <IconBtn icon={Plus} size={20} className="add" label="引用项目文件" disabled={locked} onClick={()=>act('attach')}/>
          <IconBtn icon={Puzzle} size={17} className="attachSkill" label="引用插件或技能" onClick={()=>M({type:'ext'})}/>
          <button className="control permission" title="任务权限" disabled={locked} onClick={menu('mode')}><I icon={mode==='review'?ShieldCheck:BookOpen}/>{mode==='review'&&policy.writes?'允许修改':modes[mode]}<I icon={ChevronDown} size={13}/></button>
          <div className="spacer"/>
          {locked&&draft.trim()?<>
            <button className="control" title="当前工具结束后应用新指令" onClick={()=>follow('insert')}><I icon={CornerUpRight}/>插入</button>
            <button className="control" title="排到下一轮 · Enter" onClick={()=>follow('queue')}><I icon={ListPlus}/>排队</button>
          </>:<>
          <button className="control effort" aria-label="思考模式" title="思考模式" disabled={locked} onClick={menu('effort')}>
            <I icon={Brain} size={16}/><span className="levelTitle">思考 · </span>{effortLabels[effort.value]||effort.value}<I icon={ChevronDown} size={13}/></button>
          <button className="control model" title={'切换模型 · '+model} aria-label="切换模型" disabled={locked} onClick={menu('model')}>
            <Logo id={provider}/><span className="truncate">{displayModel(model,effort.meta)}</span><I icon={ChevronDown} size={14}/></button>
          </>}
          <MicButton key={draftKey+model} s={s} append={text=>D(d=>d+text)} configure={()=>settings('voice')} notify={notify}/>
          {locked?<button className="send" aria-label={s.pending.length?'终止本轮':'停止任务'} title="停止任务" onClick={()=>act('stop',{id:s.chat})}><Square size={12} fill="currentColor"/></button>:
            <button className="send" aria-label="发送" title="发送 · Enter" disabled={!draft.trim()} onClick={send}><ArrowUp size={20} strokeWidth={2.4}/></button>}
        </div>
      </div>
      <div className="context">
        <button title={project} className="control" onClick={menu('folder')}><I icon={Folder} size={15}/><span className="truncate">{basename(project)}</span><I icon={ChevronDown} size={12}/></button>
        <i/>
        <button className={'control '+(!connected?'warm':'')} disabled={locked} title={providers[provider].endpoint} onClick={()=>connect(provider)}><I icon={local?Monitor:Cloud} size={15}/>{connected?(local?'本机运行':providers[provider].brand+' API'):status(s,provider)}</button>
        <span className="spacer"/>
        {team.enabled&&!locked&&<button className={'control '+(draft.startsWith('/分工 ')?'warm':'')} title="要求主 Agent 先分派子任务"
          onClick={()=>{D(v=>v.startsWith('/分工 ')?v.slice(4):'/分工 '+v);focus()}}>先分工</button>}
        <button className={'control '+(team.enabled?'warm':'')} title="Agent 协作" onClick={()=>settings('team')}><I icon={Users} size={15}/><span className="hideTiny">{team.enabled?'协作 · '+team.limit:'协作'}</span></button>
        <button className="control" title={'上下文 · '+growth.used.toLocaleString()+' / '+growth.size.toLocaleString()} aria-label="查看上下文" onClick={()=>settings('memory')}><I icon={CircleGauge} size={15}/>{growth.percent}%</button>
      </div>
    </>
  </div>
  return <div className={'shell '+(side?'hasSide ':'')+(panel?'hasPanel ':'')+(code?'coding':'')}>
    {side&&<Sidebar {...{s,act,modal:M,menu,connect,hide:()=>{P(null);L(false)}}}/>}
    <main>
      <header className="topbar drag">
        {!side&&<><IconBtn icon={PanelLeft} label="展开侧栏" onClick={()=>L(true)}/><IconBtn icon={SquarePen} label="新建对话" onClick={()=>act('new')}/></>}
        <div className="modebar"><button aria-label="对话模式" className={code?'':'current'} onClick={()=>showCode(false)}><MessageCircle size={14}/>对话</button>
          <button aria-label="代码模式" className={code?'current':''} onClick={()=>showCode(true)}><CodeXml size={15}/>代码{unsaved>0&&<i title={unsaved+' 个文件未保存'}/>}</button></div>
        <button title={project} className="crumb truncate" onClick={menu('folder')}>{basename(project)}</button>
        <I icon={ChevronRight} size={13}/>
        <b className="truncate">{current?.title||'新对话'}</b>
        <div className="spacer"/>
        {s.pool.length>0&&<button className={'queueFlag '+(approvals.length?'warm':'')} onClick={()=>M({type:'queue'})}><I icon={approvals.length?ShieldCheck:ListChecks} size={15}/>{approvals.length?approvals.length+' 项待确认':s.pool.length+' 个任务'}</button>}
        <IconBtn icon={PawPrint} label="打开快捷对话" onClick={()=>act('quick')}/>
        <IconBtn icon={Globe} label="TechCode 浏览器" onClick={()=>act('browser')}/>
        <IconBtn icon={FolderOpen} label="在资源管理器中打开" onClick={()=>act('explore')}/>
        <IconBtn icon={PanelRight} label="项目文件与改动" className={panel?'sel':''} onClick={()=>R(!panel)}/>
      </header>
      <div className="body">
        {code&&<Editor key={project} {...{project,act,add,notify,dirty}} theme={s.theme} locked={locked}/>}
        <div className="stage">
          {current?<><Chat s={s} locked={locked} edit={edit} act={act} settings={settings} notify={notify}/><div className="dock">{compose}</div></>:
            <section className="welcome"><div className="start">
              <button className="heroCat" aria-label={'与'+leadFor(s).name+'对话'} title={'与'+leadFor(s).name+'对话'} onClick={()=>act('quick')}><img className="heroMark" alt="" src={portrait(leadFor(s).avatar)}/></button><h1>今天想做点什么？</h1>
              {compose}
              <div className="suggestions">{suggestions.map(([icon,title,text],i)=>
                <button key={i} onClick={()=>{D(text);focus()}}><I icon={icon} size={16}/>{title}</button>)}</div>
            </div></section>}
        </div>
        {panel&&<Panel key={project} s={s} add={add} close={()=>R(false)} act={act}/>}
      </div>
    </main>
    {pop&&<Pop item={pop} close={()=>P(null)}>
      {pop.type==='model'&&(pop.pick?<ModelList s={s} id={pop.pick} choose={changeModel} back={()=>P({...pop,pick:null})}/>:<>
        <div className="popTitle">切换模型</div>
        {Object.keys(providers).map(id=><div key={id} className={'serviceOption '+(provider===id?'picked':'')}><button className="popOption" onClick={()=>changeModel(id)}>
          <Logo id={id} large/><span><b>{providers[id].title}</b><small className="truncate">{models[id]}</small></span>
          {id===provider?<I icon={Check} size={16}/>:<small>{status(s,id)}</small>}
        </button><IconBtn icon={ChevronRight} label={providers[id].title+' 模型列表'} onClick={()=>P({...pop,pick:id})}/></div>)}
        <hr/>{menuAction(SlidersHorizontal,'配置模型与密钥',()=>connect(provider))}
        {current&&<div className="popNote">更换服务商会新建对话</div>}
      </>)}
      {pop.type==='effort'&&<>
        <div className="popTitle">思考模式 · {displayModel(model,effort.meta)}</div>
        {effort.list.map(value=><button key={value} onClick={()=>act('effort',{value})}><span>{effortLabels[value]||value}</span>{value===effort.value&&<I icon={Check} size={15}/>}</button>)}
        <hr/><div className="popNote">{model.startsWith('gpt-6')?'这款模型不提供关闭选项。':effort.list.length<=1?'未检测到可调档位。':'设定会按模型保存在本机。'}更高强度可能耗时更长、消耗更多令牌。</div>
      </>}
      {pop.type==='mode'&&<><div className="popTitle">任务权限</div>
        {Object.entries(modes).map(([id,name])=><button className="popOption" key={id} onClick={()=>act('mode',{id})}>
          <I icon={id==='review'?ShieldCheck:BookOpen}/><span><b>{id==='review'&&policy.writes?'允许修改':name}</b><small>{id==='review'?'按当前项目的权限设置执行':'只允许读取与搜索项目文件'}</small></span>{mode===id&&<I icon={Check} size={15}/>}
        </button>)}<hr/>{menuAction(SlidersHorizontal,'始终允许与提问选项',()=>settings('policy'))}</>}
      {pop.type==='folder'&&<>
        <div className="popTitle">当前项目</div>
        {[s.defaultProject,...s.projects.filter(p=>p!==s.defaultProject)].map(p=><button key={p} onClick={()=>project===p?P(null):act('project',{path:p})} title={p}>
          <I icon={Folder} size={16}/><span className="truncate">{basename(p)}</span>{p===s.defaultProject&&<small>默认</small>}{project===p&&<I icon={Check} size={15}/>}
        </button>)}
        <hr/>{menuAction(FolderPlus,'打开其他项目',()=>act('project'))}
      </>}
      {pop.type==='actions'&&<>
        <div className="popNote wrap">{pop.project}</div>
        {menuAction(SquarePen,'新对话',()=>act('project',{path:pop.project}))}
        {menuAction(FolderMinus,'从侧栏移除',()=>act('hideProject',{path:pop.project}),{disabled:s.projects.length<2})}
      </>}
      {pop.type==='row'&&<>
        {menuAction(pop.c.pinned?PinOff:Pin,pop.c.pinned?'取消置顶':'置顶',()=>act('manage',{type:'pin',id:pop.c.id}))}
        {menuAction(Pencil,'重命名',()=>{M({type:'rename',c:pop.c});P(null)})}
        <hr/>{menuAction(Trash2,'移到回收站',()=>act('manage',{type:'delete',id:pop.c.id}),{className:'danger'})}
      </>}
    </Pop>}
    {modal?.type==='connect'&&<Connections s={s} initial={modal.id} close={closeModal} sync={S} notify={notify}/>}
    {modal?.type==='pref'&&<Studio tab={modal.tab} s={s} close={closeModal} theme={theme} connect={connect} notify={notify} act={act}/>}
    {modal?.type==='timed'&&<Timetable s={s} act={act} close={closeModal}/>}
    {modal?.type==='ext'&&<Extensions s={s} act={act} chosen={chosen} onChange={C} close={closeModal} notify={notify}/>}
    {modal?.type==='queue'&&<Queue s={s} act={act} close={closeModal}/>}
    {modal?.type==='search'&&<SearchDialog s={s} close={closeModal} act={act}/>}
    {modal?.type==='rename'&&<Dialog title="重命名对话" styleName="rename" close={closeModal}>
      <form onSubmit={async e=>{e.preventDefault();if(await act('manage',{type:'rename',id:modal.c.id,title:e.currentTarget.elements.title.value}))closeModal()}}>
        <div className="inputField"><input name="title" defaultValue={modal.c.title} maxLength={100} autoFocus onFocus={e=>e.target.select()}/></div>
        <div className="actionrow"><button type="button" className="btn" onClick={closeModal}>取消</button><button type="submit" className="btn primary">保存</button></div>
      </form></Dialog>}
    {toast&&<div role="status" className="toast">{toast}</div>}
  </div>
}
createRoot(document.getElementById('app')).render(<App/>)
