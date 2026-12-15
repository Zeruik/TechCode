import {Library,LoginAssist} from './web-panels.jsx'
import {Star,History,BookMarked,ShieldCheck} from 'lucide-react'
import {tr,language} from './i18n.mjs'
import {useState,useEffect,useRef,useLayoutEffect} from 'react'
import {PanelRightClose,Maximize2,Minimize2,Plus,Settings as Gear} from 'lucide-react'
import {ArrowLeft,ArrowRight,RotateCw,X,Globe,Lock,ArrowUpRight,House,Search,BookOpen,GitFork,Package,ChevronDown} from 'lucide-react'
import {IconBtn,call} from './widgets.jsx'
import {engines,engineFor,searchChallenge} from './browser.search.mjs'
import {useReading,ReadingButton,ReadingNotice,ReadingArticle,ReadingPrefs} from './browser.reading.jsx'
import './style.css'
import './browser.css'
const engineKey='techcode.searchEngine'
function Personal({s,go,reading}){
  const [confirm,set]=useState('')
  const ops=[['clearSession','清除个人会话'],['clearLogins','删除全部密码']]
  if(s.saved)ops.unshift(['forgetLogin','删除本网站密码'])
  return <div className="webPrefs">
    <section className="webSession">
      <strong><Lock size={14}/>{tr('保持登录')}</strong>
      <p>{tr('在此设备保留网站允许的登录状态。AI 只能使用临时标签页。')}</p>
      <label><input type="checkbox" checked={!!s.personalDefault} onChange={e=>go('personalDefault',{value:e.target.checked})}/>{tr('默认打开个人标签页')}</label>
      <footer>
        <button className="btn" onClick={()=>go('create',{personal:true})}><Lock size={14}/>新建个人标签页</button>
        <button className="btn" onClick={()=>go('create',{personal:false})}><Globe size={14}/>新建临时标签页</button>
      </footer>
    </section>
    <ReadingPrefs r={reading}/>
    <p>个人标签页在本机保留网站数据，AI 浏览工具无法访问。密码仅在你点击后加密保存或填写。请自行登录和完成验证。</p>
    {s.origin&&<form onSubmit={e=>{
      e.preventDefault()
      const f=e.target
      go('saveLogin',{user:f.account.value,password:f.pass.value}).then(ok=>ok&&f.reset())
    }}>
      <strong className="raw">{s.origin}</strong>
      <input name="account" aria-label="账户" placeholder="账户" autoComplete="off" required maxLength={320}/>
      <input name="pass" type="password" aria-label="密码" placeholder="密码" autoComplete="new-password" required maxLength={1024}/>
      <button className="btn" disabled={s.busy} type="submit">{tr(s.saved?'替换密码':'保存密码')}</button>
      {s.saved&&<button className="btn" type="button" disabled={s.busy} onClick={()=>go('fillLogin')}>填写账户和密码</button>}
    </form>}
    {ops.map(([action,label])=><div key={action}>
      <button onClick={()=>set(action)}>{tr(label)}</button>
      {action===confirm&&<><button className="btn" onClick={()=>set('')}>取消</button><button className="btn" onClick={()=>{set('');go(action)}}>确认</button></>}
    </div>)}
  </div>
}
const links=[[GitFork,'GitHub','https://github.com/'],[BookOpen,'MDN','https://developer.mozilla.org/zh-CN/'],[Package,'npm','https://www.npmjs.com/']]
export function Web({hide,connect}){
  const [s,S]=useState({}),[text,T]=useState(''),[error,E]=useState(''),input=useRef(),host=useRef()
  const [engine,setEngine]=useState(()=>{try{return engineFor(localStorage.getItem(engineKey))}catch{return engines[0]}})
  const [query,Q]=useState(''),homeInput=useRef(),composing=useRef(false)
  const [prefs,P]=useState(false),[focus,F]=useState(false),actions=useRef()
  const [library,Y]=useState('')
  const openList=list=>{P(false);Y(list)}
  const canStar=s.library?.eligible&&!s.busy
  const reading=useReading(s),reader=reading.value.status==='ready'
  actions.current=kind=>{
    if(kind==='web-star'&&canStar)go('star')
    if(kind==='web-history')openList('history')
    if(kind==='web-new')go('create',{personal:!!s.personal})
    if(kind==='web-remove')go('remove',{id:s.id})
    if(kind==='web-next'&&s.tabs?.length>1)go('switch',{id:s.tabs[(s.tabs.findIndex(t=>t.id===s.id)+1)%s.tabs.length].id})
  }
  useEffect(()=>{
    const off=window.desktop.listen(e=>{
      if(e.web)S(e.web)
      if(e.type==='web-focus')input.current?.select()
      actions.current(e.type)
    })
    call('web',{kind:'webState'}).then(s=>s&&S(s))
    const keys=e=>{
      if(!(e.ctrlKey||e.metaKey)||e.defaultPrevented||document.querySelector('.scrim'))return
      if(e.key==='l'){e.preventDefault();input.current.select()}
      const kind=({d:'web-star',h:'web-history',t:'web-new',w:'web-remove',Tab:'web-next'})[e.key]
      if(kind&&e.target.closest?.('.webPane')){e.preventDefault();actions.current(kind)}
    }
    addEventListener('keydown',keys)
    return ()=>{off();removeEventListener('keydown',keys)}
  },[])
  const [last,L]=useState(''),[slow,H]=useState(false)
  useLayoutEffect(()=>{T(s.pending||s.url||'')},[s.id,s.pending,s.url])
  useLayoutEffect(()=>{
    P(false);Y('');Q('');L('');E('')
    document.querySelector('.webTabs .picked')?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[s.id])
  useEffect(()=>{if(s.handoff){P(false);Y('')}},[s.handoff?.key])
  useEffect(()=>{
    H(false)
    if(s.busy){const id=setTimeout(()=>H(true),8000);return ()=>clearTimeout(id)}
  },[s.busy,s.pending])
  useEffect(()=>{
    let last
    function layout(){
      if(!host.current)return
      const r=host.current.getBoundingClientRect()
      const rect=(library||!s.url||document.querySelector('.scrim,.pop,.ideMenu,.palette,.dividing,.drawerShade'))?null:r.toJSON()
      const key=JSON.stringify(rect)
      if(last===key)return
      last=key
      call('web',{kind:'layout',rect,tab:s.id,reader}).catch(()=>{})
    }
    layout()
    const size=new ResizeObserver(layout),dom=new MutationObserver(layout)
    size.observe(host.current);dom.observe(document.body,{childList:true,subtree:true})
    addEventListener('resize',layout)
    return ()=>{size.disconnect();dom.disconnect();removeEventListener('resize',layout)}
  },[!!s.url,s.id,focus,prefs,reader,library])
  useEffect(()=>()=>{if(s.id)call('web',{kind:'layout',rect:null,tab:s.id}).catch(()=>{})},[s.id])
  function go(kind,url){
    if(['address','home','open','assist','back','forward','reload'].includes(kind))Y('')
    if(kind!=='libraryList')E('')
    return call('web',{kind,tab:s.id,origin:s.origin,revision:s.revision,engine:engine.id,...(typeof url==='object'?url:{url})}).then(ok=>{
      if(kind==='fillLogin')P(false)
      return ok
    }).catch(e=>E(e.message))
  }
  function submit(e,value){
    e.preventDefault()
    if(!composing.current&&value.trim()){L(value);go('address',value)}
  }
  const challenge=searchChallenge(s.url)
  function home(){Y('');T('');Q('');L('');E('');if(s.url||s.busy)go('home');else homeInput.current?.focus()}
  function choose(id){
    const next=engineFor(id)
    setEngine(next)
    if(s.url&&last){T(last);input.current.focus()}
    try{localStorage.setItem(engineKey,next.id)}catch{E('未能记住搜索引擎，本次仍可使用。')}
  }
  const chooser=<label className="webPicker" title="切换搜索引擎"><Search size={14}/>
    <select aria-label="搜索引擎" value={engine.id} onChange={e=>choose(e.target.value)}>
      {engines.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}
    </select><ChevronDown size={13}/></label>
  const hint=language()==='zh-CN'?'用'+engine.name+'搜索或输入网址':tr('搜索或输入网址')+' · '+tr(engine.name)
  return <section className={'webPane'+(focus?' webFocus':'')}
    onCompositionStart={()=>{composing.current=true}}
    onCompositionEnd={()=>{composing.current=false}}
    onBlur={()=>{composing.current=false}}
    onKeyDown={e=>{if(e.key==='Enter'&&(e.nativeEvent.isComposing||e.keyCode===229))e.preventDefault()}}>
    <div className="webHead">
    <div className="webTabs">{s.tabs?.map(t=><div key={t.id} className={t.id===s.id?'picked':''}>
      <button aria-pressed={t.id===s.id} title={[t.role,t.title||tr('浏览器首页'),t.activity].filter(Boolean).join(' · ')} onClick={()=>go('switch',{id:t.id})}>
        {t.personal?<Lock size={12}/>:<Globe size={12}/>} {(t.activity||t.role)&&<small className="raw">{t.activity||t.role}</small>}<span data-no-i18n className="truncate">{t.title||tr('浏览器首页')}</span>
      </button>
      <IconBtn size={12} label="关闭标签页" icon={X} onClick={()=>go('remove',{id:t.id})}/>
    </div>)}</div>
    <IconBtn label={s.personal?'新建个人标签页':'新建临时标签页'} icon={Plus} onClick={()=>go('create',{personal:!!s.personal})}/>
    <IconBtn label={focus?'恢复面板':'放大面板'} icon={focus?Minimize2:Maximize2} onClick={()=>F(!focus)}/>
    <IconBtn label="收起右侧栏" icon={PanelRightClose} onClick={hide}/>
    <IconBtn label="关闭网页" icon={X} onClick={()=>go('close')}/></div>
    <div className="webTools">
      <button onClick={()=>{Y('');P(!prefs)}} title="浏览器设置" aria-label="浏览器设置">{s.personal?<Lock size={14}/>:<Gear size={14}/>}<span>{tr(s.personal?'个人会话':'临时会话')}</span></button>
      <span className="spacer"/>
      <IconBtn size={15} icon={BookMarked} label="网页收藏" className={library==='bookmarks'?'chosen':''} onClick={()=>openList(library==='bookmarks'?'':'bookmarks')}/>
      <IconBtn size={16} icon={History} label="浏览历史" className={library==='history'?'chosen':''} onClick={()=>openList(library==='history'?'':'history')}/>
      {s.url&&<IconBtn size={16} icon={ShieldCheck} label="登录协助" className={s.handoff?'chosen':''} onClick={()=>{P(false);go('assist')}}/>}
      {!prefs&&!library&&!s.handoff&&s.url&&!s.personal&&<ReadingButton r={reading}/>}
      <select aria-label="网页缩放" value={s.zoom??1} onChange={e=>go('zoom',{value:Number(e.target.value)})}>
        <option value={0}>适应宽度</option>
        {[65,80,100,125,150].map(n=><option value={n/100} key={n}>{n}%</option>)}
      </select>
      {s.extension?<button onClick={()=>go('marketItem',s.extension)}>在 VS Code 打开</button>:s.url&&chooser}
    </div>
    {prefs&&<Personal key={s.id+':'+s.revision} s={s} go={go} reading={reading}/>}
    {s.profileWarning&&<div role="alert" className="webError">{tr('个人会话设置未保存，请检查本地存储。')}</div>}
    {s.autoSite&&<div className="webError"><button onClick={()=>go('revoke')}>撤销网站授权</button> · {s.autoSite}</div>}
    <form className="webBar" onSubmit={e=>submit(e,input.current.value)}>
      <IconBtn type="button" icon={ArrowLeft} label="后退" disabled={!s.back} onClick={()=>go('back')}/>
      <IconBtn type="button" icon={ArrowRight} label="前进" disabled={!s.forward} onClick={()=>go('forward')}/>
      <IconBtn type="button" icon={s.busy?X:RotateCw} label={s.busy?'停止加载':'刷新'} disabled={!s.url&&!s.busy} onClick={()=>go(s.busy?'halt':'reload')}/>
      <IconBtn type="button" icon={House} label="浏览器首页" onClick={home}/>
      <label><Globe size={15}/><input ref={input} value={text} onChange={e=>T(e.target.value)} onFocus={e=>e.target.select()} autoComplete="off" spellCheck={false} aria-label="网址" placeholder={hint}/></label>
      {s.url&&<IconBtn icon={Star} className={s.library?.starred?'isStarred':''} disabled={!canStar} label={tr(s.library?.starred?'取消收藏':'收藏网页')} onClick={()=>go('star')}/>}
      <IconBtn type="submit" label="访问" icon={ArrowUpRight}/>
    </form>
    {s.busy&&<progress className="webLoading" aria-label="正在加载"/>}
    {(error||s.error||slow||challenge)&&<div role="alert" className="webError">
      {tr(error||s.error||(challenge?'搜索引擎要求验证。请在网页中完成验证，或切换引擎后重试。':'加载较慢，可以重试或切换搜索引擎。'))}
      {last&&<button className="btn" onClick={()=>go('address',last)}>重试</button>}
    </div>}
    {!library&&!prefs&&<LoginAssist s={s} go={go} connect={connect}/>}
    {!library&&s.library?.notice&&<div role="alert" className="webError">{tr(s.library.notice)}</div>}
    {!library&&!s.handoff&&<ReadingNotice r={reading}/>}
    <div className="webViewport" ref={host}>{library&&<Library key={library} s={s} go={go} kind={library} select={Y}/>}
      {!library&&reader&&<ReadingArticle v={reading.value}/>}{!library&&s.url===''&&<div className="webWelcome">
      <div className="webStart">
        <h2><img alt="" src="techcode.ico"/>TechCode</h2>
        <form className="webSearch" onSubmit={e=>submit(e,homeInput.current.value)}>
          <input ref={homeInput} aria-label="首页搜索" placeholder={hint} spellCheck={false} autoComplete="off" autoFocus value={query} onChange={e=>Q(e.target.value)}/>
          <div>{chooser}<span className="spacer"/><IconBtn type="submit" icon={ArrowRight} label="搜索或访问" disabled={!query.trim()}/></div>
        </form>
        <nav aria-label="常用开发网站">{links.map(([Icon,name,url])=><button key={name} title={url} onClick={()=>go('open',url)}><Icon size={15}/>{name}</button>)}</nav>
      </div>
      {s.personal?<small className="webKeep"><Lock size={13}/>{tr('个人会话 · 保持登录')}</small>:
        <button className="webKeep" onClick={()=>go('create',{personal:true})}><Lock size={13}/>{tr('使用个人标签页可保留登录状态')}</button>}
    </div>}
    </div>
  </section>
}

export function Split({name,resize,vertical=false}){
  const [active,A]=useState(false),start=useRef()
  const pos=e=>vertical?e.clientY:e.clientX
  return <div role="separator" tabIndex={0} aria-label={name} className={'divider '+(vertical?'across':'')}
    onKeyDown={e=>{if(e.key.startsWith('Arrow'))resize(e.key==='ArrowLeft'||e.key==='ArrowUp'?-14:14)}}
    onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);start.current=pos(e);A(true)}}
    onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){resize(pos(e)-start.current);start.current=pos(e)}}}
    onLostPointerCapture={()=>A(false)}>{active&&<i className="dividing"/>}</div>
}
