import {tr,language} from './i18n.mjs'
import {useState,useEffect,useRef} from 'react'
import {PanelRightClose} from 'lucide-react'
import {ArrowLeft,ArrowRight,RotateCw,X,Globe,Lock,ArrowUpRight,House,Search,BookOpen,GitFork,Package,ChevronDown} from 'lucide-react'
import {IconBtn,call} from './widgets.jsx'
import {engines,engineFor,searchChallenge} from './browser.search.mjs'
import './style.css'
import './browser.css'
const engineKey='techcode.searchEngine'
const links=[[GitFork,'GitHub','https://github.com/'],[BookOpen,'MDN','https://developer.mozilla.org/zh-CN/'],[Package,'npm','https://www.npmjs.com/']]
export function Web({hide}){
  const [s,S]=useState({}),[text,T]=useState(''),[error,E]=useState(''),input=useRef(),host=useRef()
  const [engine,setEngine]=useState(()=>{try{return engineFor(localStorage.getItem(engineKey))}catch{return engines[0]}})
  const [query,Q]=useState(''),homeInput=useRef(),composing=useRef(false)
  useEffect(()=>{
    const off=window.desktop.listen(e=>{
      if(e.web)S(e.web)
      if(e.type==='web-focus')input.current?.select()
    })
    call('web',{kind:'webState'}).then(s=>s&&S(s))
    const keys=e=>{if(e.ctrlKey&&e.key==='l'&&!e.defaultPrevented&&!document.querySelector('.scrim')){e.preventDefault();input.current.select()}}
    addEventListener('keydown',keys)
    return ()=>{off();removeEventListener('keydown',keys)}
  },[])
  const [last,L]=useState(''),[slow,H]=useState(false)
  useEffect(()=>{T(s.pending||s.url||'')},[s.pending,s.url])
  useEffect(()=>{
    H(false)
    if(s.busy){const id=setTimeout(()=>H(true),8000);return ()=>clearTimeout(id)}
  },[s.busy,s.pending])
  useEffect(()=>{
    let last
    function layout(){
      if(!host.current)return
      const r=host.current.getBoundingClientRect()
      const rect=(!s.url||document.querySelector('.scrim,.pop,.ideMenu,.palette,.dividing'))?null:r.toJSON()
      const key=JSON.stringify(rect)
      if(last===key)return
      last=key
      call('web',{kind:'layout',rect}).catch(()=>{})
    }
    layout()
    const size=new ResizeObserver(layout),dom=new MutationObserver(layout)
    size.observe(host.current);dom.observe(document.body,{childList:true,subtree:true})
    addEventListener('resize',layout)
    return ()=>{size.disconnect();dom.disconnect();removeEventListener('resize',layout);call('web',{kind:'layout',rect:null}).catch(()=>{})}
  },[!!s.url])
  function go(kind,url){E('');call('web',{kind,url,engine:engine.id}).catch(e=>E(e.message))}
  function submit(e,value){
    e.preventDefault()
    if(!composing.current&&value.trim()){L(value);go('address',value)}
  }
  const challenge=searchChallenge(s.url)
  function home(){T('');Q('');L('');E('');if(s.url||s.busy)go('home');else homeInput.current?.focus()}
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
  return <section className="webPane"
    onCompositionStart={()=>{composing.current=true}}
    onCompositionEnd={()=>{composing.current=false}}
    onBlur={()=>{composing.current=false}}
    onKeyDown={e=>{if(e.key==='Enter'&&(e.nativeEvent.isComposing||e.keyCode===229))e.preventDefault()}}>
    <div className="webHead"><Globe size={15}/><b>浏览器</b><span className="spacer"/>{s.extension?<button onClick={()=>go('marketItem',s.extension)}>在 VS Code 打开</button>:s.url?chooser:<span title="退出 TechCode 后清除网页会话"><Lock size={12}/> 临时会话</span>}
    <IconBtn label="收起右侧栏" icon={PanelRightClose} onClick={hide}/>
    <IconBtn label="关闭网页" icon={X} onClick={()=>go('close')}/></div>
    <form className="webBar" onSubmit={e=>submit(e,input.current.value)}>
      <IconBtn type="button" icon={ArrowLeft} label="后退" disabled={!s.back} onClick={()=>go('back')}/>
      <IconBtn type="button" icon={ArrowRight} label="前进" disabled={!s.forward} onClick={()=>go('forward')}/>
      <IconBtn type="button" icon={s.busy?X:RotateCw} label={s.busy?'停止加载':'刷新'} disabled={!s.url&&!s.busy} onClick={()=>go(s.busy?'halt':'reload')}/>
      <IconBtn type="button" icon={House} label="浏览器首页" onClick={home}/>
      <label><Globe size={15}/><input ref={input} value={text} onChange={e=>T(e.target.value)} onFocus={e=>e.target.select()} autoComplete="off" spellCheck={false} aria-label="网址" placeholder={hint}/></label>
      <IconBtn type="submit" label="访问" icon={ArrowUpRight}/>
    </form>
    {s.busy&&<progress className="webLoading" aria-label="正在加载"/>}
    {(error||s.error||slow||challenge)&&<div role="alert" className="webError">
      {tr(error||s.error||(challenge?'搜索引擎要求验证。请在网页中完成验证，或切换引擎后重试。':'加载较慢，可以重试或切换搜索引擎。'))}
      {last&&<button className="btn" onClick={()=>go('address',last)}>重试</button>}
    </div>}
    <div className="webViewport" ref={host}>{s.url===''&&<div className="webWelcome">
      <div className="webStart">
        <h2><img alt="" src="techcode.ico"/>TechCode</h2>
        <form className="webSearch" onSubmit={e=>submit(e,homeInput.current.value)}>
          <input ref={homeInput} aria-label="首页搜索" placeholder={hint} spellCheck={false} autoComplete="off" autoFocus value={query} onChange={e=>Q(e.target.value)}/>
          <div>{chooser}<span className="spacer"/><IconBtn type="submit" icon={ArrowRight} label="搜索或访问" disabled={!query.trim()}/></div>
        </form>
        <nav aria-label="常用开发网站">{links.map(([Icon,name,url])=><button key={name} title={url} onClick={()=>go('open',url)}><Icon size={15}/>{name}</button>)}</nav>
      </div>
      <small>收起面板会保留网页。AI 浏览需经你确认。</small>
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
