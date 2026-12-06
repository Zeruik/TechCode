import {useState,useEffect,useRef} from 'react'
import {PanelRightClose} from 'lucide-react'
import {ArrowLeft,ArrowRight,RotateCw,X,Globe,Lock,ArrowUpRight} from 'lucide-react'
import {IconBtn,call} from './widgets.jsx'
import './style.css'
import './browser.css'
export function Web({hide}){
  const [s,S]=useState({}),[text,T]=useState(''),[error,E]=useState(''),input=useRef(),host=useRef()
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
  useEffect(()=>{T(s.url||'')},[s.url])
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
  function go(kind,url){E('');call('web',{kind,url}).catch(e=>E(e.message))}
  return <section className="webPane">
    <div className="webHead"><Globe size={15}/><b>浏览器</b><span className="spacer"/>{s.extension?<button onClick={()=>go('marketItem',s.extension)}>在 VS Code 打开</button>:<span title="退出 TechCode 后清除会话"><Lock size={12}/> 临时会话</span>}
    <IconBtn label="收起右侧栏" icon={PanelRightClose} onClick={hide}/>
    <IconBtn label="关闭网页" icon={X} onClick={()=>go('close')}/></div>
    <form className="webBar" onSubmit={e=>{e.preventDefault();const v=text.trim();go('open',v.includes(':')?v:'https://'+v)}}>
      <IconBtn type="button" icon={ArrowLeft} label="后退" disabled={!s.back} onClick={()=>go('back')}/>
      <IconBtn type="button" icon={ArrowRight} label="前进" disabled={!s.forward} onClick={()=>go('forward')}/>
      <IconBtn type="button" icon={s.busy?X:RotateCw} label={s.busy?'停止加载':'刷新'} disabled={!s.url} onClick={()=>go(s.busy?'halt':'reload')}/>
      <label><Globe size={17}/><input ref={input} value={text} onChange={e=>T(e.target.value)} onFocus={e=>e.target.select()} autoFocus aria-label="网址" placeholder="输入 HTTPS 网址或本机开发地址"/></label>
      <IconBtn type="submit" label="访问" icon={ArrowUpRight}/>
    </form>
    {(error||s.error)&&<div className="webError">{error||s.error}</div>}
    <div className="webViewport" ref={host}>{!s.url&&<div className="webWelcome"><Globe size={44}/><h2>TechCode 浏览器</h2><p>在地址栏打开网站，或在对话里让主 Agent 协助浏览。</p><small>收起保留页面，关闭会丢弃当前页。Agent 操作始终需要确认。</small></div>}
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
