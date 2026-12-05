import {useState,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft,ArrowRight,RotateCw,X,Globe,Lock,ArrowUpRight} from 'lucide-react'
import {IconBtn,call} from './widgets.jsx'
import './style.css'
import './browser.css'
function Web(){
  const [s,S]=useState({}),[text,T]=useState(''),[error,E]=useState(''),input=useRef()
  useEffect(()=>{
    const off=window.desktop.listen(S)
    call('webState').then(S)
    const keys=e=>{if(e.ctrlKey&&e.key==='l'){e.preventDefault();input.current.select()}}
    addEventListener('keydown',keys)
    return ()=>{off();removeEventListener('keydown',keys)}
  },[])
  useEffect(()=>{T(s.url||'')},[s.url])
  function go(op,url){E('');call(op,{url}).catch(e=>E(e.message))}
  return <>
    <form className="webBar" onSubmit={e=>{e.preventDefault();const v=text.trim();go('open',v.includes(':')?v:'https://'+v)}}>
      <IconBtn type="button" icon={ArrowLeft} label="后退" disabled={!s.back} onClick={()=>go('back')}/>
      <IconBtn type="button" icon={ArrowRight} label="前进" disabled={!s.forward} onClick={()=>go('forward')}/>
      <IconBtn type="button" icon={s.busy?X:RotateCw} label={s.busy?'停止加载':'刷新'} disabled={!s.url} onClick={()=>go(s.busy?'halt':'reload')}/>
      <label><Globe size={17}/><input ref={input} value={text} onChange={e=>T(e.target.value)} onFocus={e=>e.target.select()} autoFocus aria-label="网址" placeholder="输入 HTTPS 网址或本机开发地址"/></label>
      <IconBtn type="submit" label="访问" icon={ArrowUpRight}/>
      {s.extension?<button type="button" className="btn" title={s.extension} onClick={()=>go('marketItem',s.extension)}>在 VS Code 打开</button>:
        <span title="退出 TechCode 后清除会话"><Lock size={14}/>临时会话</span>}
    </form>
    {(error||s.error)&&<div className="webError">{error||s.error}</div>}
    {!s.url&&<div className="webWelcome"><Globe size={44}/><h2>TechCode 浏览器</h2><p>在地址栏打开网站，或在对话里让主 Agent 协助浏览。</p><small>模型每次访问都需确认。请勿在这里输入敏感信息。</small></div>}
  </>
}
createRoot(document.getElementById('app')).render(<Web/>)
