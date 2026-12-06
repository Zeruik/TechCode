import {setLocale,tr} from './i18n.mjs'
import {useState,useRef,useEffect,useLayoutEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {PawPrint,ArrowUp,Square,Folder,ArrowUpRight,ChevronRight,X,SquarePen,LoaderCircle,ArrowDown,
  ShieldCheck,ShieldAlert,Sparkle,Brain,MessageCircle,ScanSearch,Check,ChevronDown} from 'lucide-react'
import {IconBtn,CopyBtn,Logo,call,basename} from './widgets.jsx'
import {modes,effortLabels,providers} from './providers.mjs'
import {EffortSlider} from './effort.jsx'
import {Markdown} from './chat.jsx'
import {MicButton,Speak} from './voice-ui.jsx'
import {portrait} from './team.mjs'
import {PetRequest} from './pet-request.jsx'
import {clockText} from './companion-state.mjs'
import {ListPlus,CornerUpRight} from 'lucide-react'
import './style.css'
import './pet-theme.css'
import './quick.css'

function Clock({start}){
  const [now,N]=useState(Date.now())
  useEffect(()=>{const id=setInterval(()=>N(Date.now()),1000);return ()=>clearInterval(id)},[])
  return <time>{clockText(start,now)}</time>
}
function Turn({t,s,notify}){
  return <article className="qTurn">
    <div className="qUser">{t.prompt}{(t.files>0||t.extensions>0)&&<small>已附加引用 · 在主窗口查看</small>}</div>
    {t.reply&&<Markdown value={t.reply}/>}
    {t.status==='error'&&<p className="danger">{t.error||'本轮任务未完成。'}</p>}
    {t.status==='stopped'&&<small>任务已停止</small>}
    {t.status==='done'&&!t.reply&&<small>任务结束，可在主窗口查看记录。</small>}
    {t.reply&&t.status!=='running'&&<div className="inline"><CopyBtn label="复制回复" text={t.reply}/><Speak text={t.reply} s={s} notify={notify}/></div>}
  </article>
}
function Quick(){
  const [s,S]=useState(),[draft,D]=useState(''),[err,E]=useState(''),[away,A]=useState(false),[sending,B]=useState(false)
  const drafts=useRef(new Map()),area=useRef(),scroll=useRef(),ime=useRef(false),stick=useRef(true),busy=useRef(false)
  const [picker,P]=useState(null),[mic,trigger]=useState(0),bookmark=useRef()
  const k=s?JSON.stringify([s.scope.project,s.scope.provider,s.scope.relay,s.scope.localStamp,s.scope.model,s.scope.chat]):''
  function edit(str){
    if(str)drafts.current.set(k,str)
    else drafts.current.delete(k)
    D(str);E('')
  }
  function bottom(){
    bookmark.current=null
    const box=scroll.current
    if(box)box.scrollTop=box.scrollHeight
    A(false);stick.current=true
  }
  const focus=()=>requestAnimationFrame(()=>area.current?.focus())
  useLayoutEffect(()=>{
    P(null);D(drafts.current.get(k)||'');E('')
    if(!k)return
    if(bookmark.current?.key===k&&scroll.current){
      stick.current=false;scroll.current.scrollTop=bookmark.current.top;A(true)
    }else bottom()
    focus()
  },[k])
  useLayoutEffect(()=>{Object.assign(document.documentElement.dataset,{theme:s?.theme||'system',palette:s?.palette||'red'})},[s?.theme,s?.palette])
  useLayoutEffect(()=>{
    const a=area.current
    if(a){a.style.height='auto';a.style.height=Math.min(92,Math.max(38,a.scrollHeight))+'px'}
    if(s&&stick.current)bottom()
  },[draft,s])
  async function act(op,args){
    E('');if(op!=='think')P(null)
    try{return await call(op,args)}
    catch(e){E(e.message)}
  }
  useEffect(()=>{
    let latest=false
    const off=window.desktop.listen(e=>{
      if(e.type==='collapse'){latest=true;trigger(0);S(null)}
      if(e.type==='dictate'||(e.type==='brief'&&e.focus))consume()
      if(e.type==='brief'){latest=true;S(e.data);if(e.focus)focus()}
      if(e.type==='brief-pool')S(v=>v?{...v,pool:e.pool}:v)
      if(e.type==='brief-turn')S(v=>v&&e.chat===v.scope.chat&&e.turn.id===v.scope.last?
        {...v,request:e.request,turns:[...v.turns.slice(0,-1),e.turn]}:v)
    })
    const consume=()=>call('consumeMic').then(ok=>ok&&trigger(v=>v+1)).catch(()=>{})
    call('brief').then(v=>{if(!latest)S(v);consume()}).catch(e=>{if(!latest)E(e.message)})
    return off
  },[])
  useEffect(()=>{
    const key=e=>{
      if(e.key==='Escape'&&!e.isComposing&&!ime.current){
        if(picker){P(null);focus()}else act('collapse')
      }
    }
    const outside=e=>{if(picker&&!e.target.closest('.qSelect,.qEffort,.qModel'))P(null)}
    addEventListener('keydown',key)
    addEventListener('pointerdown',outside)
    return ()=>{removeEventListener('keydown',key);removeEventListener('pointerdown',outside)}
  },[picker])
  useLayoutEffect(()=>{
    const clear=!sending&&!drafts.current.size&&!draft&&!picker
    document.documentElement.dataset.updateClear=clear?'1':'0'
    document.documentElement.dataset.quickIdle=clear&&!s&&!bookmark.current&&!ime.current?'1':'0'
  })
  setLocale(s?.language)
  if(!s)return <div className="qCard"><span className="loading">{err||'正在打开快捷对话…'}</span></div>
  const {scope,pool,turns}=s,{project,provider,mode,model,effort}=scope
  const running=!!pool.status
  const expand=()=>act('expand')
  const modelConfig=id=>act('expand',{models:true,id})
  const pick=type=>P(picker===type?null:type)
  const suggest=prompt=>{edit(prompt);focus()}
  async function submit(kind='queue'){
    if(!draft.trim()||busy.current||pool.status==='stopping')return
    if(!running&&!s.connected){E(tr('请先选择可用模型，或在主窗口检查连接。'));P('model');return}
    busy.current=true;B(true)
    try{
      if(await act(running?'quickFollow':'submit',{scope,prompt:draft.trim(),kind})){
        drafts.current.delete(k);D('');bottom();focus()
      }
    }finally{busy.current=false;B(false)}
  }
  return <div className="qCard">
    <header className="qBar drag">
      <img width="24" height="24" alt="" src={portrait(s.lead.avatar)}/><b className="truncate">{s.lead.name}</b>
      <span className="qProject" title={project}><Folder size={13}/><span className="truncate">{s.standalone?'独立对话':s.projectTitle||basename(project)}</span></span>
      <div className="spacer"/>
      <IconBtn icon={SquarePen} size={16} label="新对话" onClick={()=>act('fresh',{scope})}/>
      <IconBtn icon={ArrowUpRight} size={19} label="回到主窗口" onClick={expand}/>
      <IconBtn icon={X} label="收起快捷对话" onClick={()=>act('collapse')}/>
    </header>
    {turns.length>0&&<div className="qStatus"><b className="truncate" title={s.title}>{s.title}</b>
      {pool.waiting>0&&<span>{tr('排队')} · {pool.waiting}</span>}{running&&<Clock start={pool.start}/>}</div>}
    {pool.count>0&&<button className="approveHint" onClick={()=>act('review',{id:pool.target})}>
      <ShieldAlert size={16}/>{pool.status==='approval'?'当前任务等待确认':pool.count+' 个后台任务待确认'}
      <div className="spacer"/>到主窗口查看<ChevronRight size={14}/>
    </button>}
    {s.request&&<PetRequest key={s.request.call} {...{s,act}}/>}
    <div className="qBody">
      {turns.length?<div ref={scroll} className="qScroll" onScroll={e=>{
        const box=e.currentTarget
        stick.current=box.scrollHeight-box.scrollTop-box.clientHeight<35;A(!stick.current)
        bookmark.current=stick.current?null:{key:k,top:box.scrollTop}
      }}>
        {s.more&&<button className="earlier" onClick={expand}>在主窗口查看更早的对话<ArrowUpRight size={12}/></button>}
        {turns.map(t=><Turn key={t.id} t={t} s={s} notify={E}/>)}
        {running&&pool.status!=='approval'&&<div className="qProg"><LoaderCircle size={13} className="spin"/>
          {pool.status==='queued'?pool.reason||'正在排队':pool.status==='stopping'?'正在停止':tr(turns.at(-1).tool)||'正在回复…'}</div>}
      </div>:<div className="qHello">
        <div className="qArt"><Sparkle/><img alt="" draggable="false" src={portrait(s.lead.avatar)}/><Sparkle/></div>
        <h2>我在呢，想聊点什么？</h2>
        <div className="chips">
          <button onClick={()=>suggest(s.lead.name+tr('，陪我聊聊吧。'))}><MessageCircle size={14}/>聊聊天</button>
          <button onClick={()=>suggest(tr('看看当前项目的目录，告诉我可以从哪里入手。'))}><ScanSearch size={14}/>看看项目</button>
        </div>
      </div>}
      {away&&<IconBtn className="qBottom" icon={ArrowDown} label="滚到底部" onClick={bottom}/>}
    </div>
    <footer>
      {err&&<div className="qError" role="alert">{err}</div>}
      <div className="qBox">
        <textarea aria-label={s.lead.name==='小红'?tr('发给小红'):tr('对话')+' · '+s.lead.name} value={draft} maxLength={64000} rows={1} ref={area} readOnly={sending}
          placeholder={running?'插入当前任务或排到下一轮…':turns.length?'继续聊…':'问问 '+s.lead.name+'…'}
          onChange={e=>edit(e.target.value)}
          onCompositionStart={()=>{ime.current=true}} onCompositionEnd={()=>{setTimeout(()=>{ime.current=false},50)}}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&!ime.current&&e.keyCode!==229){e.preventDefault();submit()}}}/>
        <div className="qControls">
          {running?<div className="qFollow">
            <button title="插入当前任务，跳过主助手待确认的操作" disabled={!draft.trim()||sending||pool.status==='stopping'} onClick={()=>submit('insert')}><CornerUpRight size={15}/>插入</button>
            <button title="排到下一轮 · Enter" disabled={!draft.trim()||sending||pool.status==='stopping'} onClick={()=>submit('queue')}><ListPlus size={15}/>排队</button>
          </div>:<><button aria-label="切换模型" title={model+' · 切换模型'} className={'qModel'+(s.connected?'':' warm')} onClick={()=>pick('model')} disabled={sending}>
            <Logo id={provider}/><span className="truncate">{s.display}</span><ChevronDown size={12}/>
          </button>
          <button className="qEffort" aria-label="思考模式" title="思考模式" disabled={running||sending} onClick={()=>pick('think')}>
            <Brain size={14}/>思考 · {effortLabels[effort]||effort}<ChevronDown size={12}/>
          </button></>}
          <div className="spacer"/>
          <MicButton s={s} trigger={mic} append={v=>edit(draft+v)} notify={E} configure={()=>act('voice')}/>
          {running?<button className="send" aria-label="停止任务" title="停止当前任务" onClick={()=>act('cancel',{scope})}><Square size={12} fill="currentColor"/></button>:
            <button className="send" aria-label="发送" title="Enter 发送 · Shift + Enter 换行" disabled={sending||!draft.trim()} onClick={()=>submit()}><ArrowUp size={18} strokeWidth={2.4}/></button>}
          {!running&&picker&&<div className={'qSelect '+picker}>
            {picker==='model'?<>
              <div className="split"><small>常用模型</small><button onClick={()=>modelConfig(provider)}>全部模型<ArrowUpRight size={13}/></button></div>
              {s.choices.map(o=>{
                const selected=provider===o.id&&model===o.model
                return <button className={selected?'sel':''} key={o.id+o.model} title={o.model}
                  onClick={()=>o.ready?act('choose',{scope,id:o.id,model:o.model}):modelConfig(o.id)}>
                  <Logo id={o.id}/><span className="truncate">{o.title}</span><div className="spacer"/>
                  {o.ready?(selected&&<Check size={15}/>):<small>配置 ↗</small>}
                </button>
              })}
              <p className="fine">切换服务商会新建对话，云端按用量计费。</p>
            </>:<EffortSlider key={k+s.efforts.join('/')} value={effort} list={s.efforts} defaultValue={s.defaultEffort}
              model={s.display} models={()=>P('model')} save={value=>act('think',{scope,value})}/>}
          </div>}
        </div>
      </div>
      <div className="qFoot"><ShieldCheck size={13}/>{mode==='read'?modes.read:scope.access==='full'?'完全访问':scope.access==='assist'?tr('帮我批准'):scope.access==='auto'?'允许修改':modes[mode]} <span>·</span> {provider==='local'?'本机接口':providers[provider].brand+' API'}
        <div className="spacer"/>{running?tr('排到下一轮 · Enter'):tr('Enter 发送')}</div>
    </footer>
  </div>
}
createRoot(document.getElementById('app')).render(<Quick/>)
