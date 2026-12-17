import {setLocale,tr} from './i18n.mjs'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Check,MessageCircle,ShieldAlert,TriangleAlert,SquarePen,AudioLines,ChevronUp,ChevronDown,ChevronLeft,ChevronRight,Heart} from 'lucide-react'
import {portrait,avatars,defaultAvatar} from './team.mjs'
import {clockText} from './companion-state.mjs'
import './pet-theme.css'
import './pet.css'

const call=(op,data)=>window.desktop.call(op,data)
function Cat(){
  const [s,S]=useState({}),[hover,H]=useState(false),[sleep,Z]=useState(false),[ended,E]=useState('')
  const [pick,P]=useState(null),[heart,F]=useState(0),[error,W]=useState(''),[,tick]=useState(0)
  const tasks=s.notices||[],pos=Math.max(0,tasks.findIndex(n=>n.turn===pick)),n=tasks[pos]
  setLocale(s.language)
  const pointer=useRef(null)
  useLayoutEffect(()=>{
    Object.assign(document.documentElement.dataset,{theme:s.theme||'system',palette:s.palette||'red'})
  },[s.theme,s.palette])
  useEffect(()=>{
    if(!s.forward)return
    let ignore
    const move=e=>{
      const value=!pointer.current&&!document.elementFromPoint(e.clientX,e.clientY)?.closest('button,.dock,.bubble')
      if(ignore!==value){ignore=value;call('passthrough',{value})}
    }
    document.addEventListener('mousemove',move)
    return ()=>document.removeEventListener('mousemove',move)
  },[s.forward])
  useEffect(()=>{if(heart){const t=setTimeout(()=>F(0),1400);return ()=>clearTimeout(t)}},[heart])
  useEffect(()=>{
    W('')
    if(!n||n.end)return
    const t=setInterval(()=>tick(v=>v+1),1000)
    return ()=>clearInterval(t)
  },[n?.turn,n?.end])
  useEffect(()=>{
    let done
    const stop=window.desktop.listen(e=>{
      if(e.type!=='counts')return
      S(e.data)
      if(e.finished){
        clearTimeout(done);E(e.finished)
        done=setTimeout(()=>E(''),11000)
      }
    })
    call('counts').then(r=>S(r.value||{}))
    return ()=>{stop();clearTimeout(done)}
  },[])
  useEffect(()=>{
    Z(false)
    if(hover||s.open||s.count||ended)return
    const sleepTimer=setTimeout(()=>Z(true),180000)
    return ()=>clearTimeout(sleepTimer)
  },[hover,s.open,s.count,ended])
  function move(e,phase){
    if(phase==='start'){
      if(e.button!==0||!e.isPrimary)return
      if(e.shiftKey){F(Date.now());return}
      pointer.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);E('')
    }
    if(pointer.current!==e.pointerId)return
    if(phase==='drop'||phase==='cancel')pointer.current=null
    call('drag',{x:e.screenX,y:e.screenY,phase})
  }
  const avatar=s.look?.avatar??defaultAvatar,name=s.look?.name||tr(avatars[avatar])
  const pose=s.count&&!s.confirm?'work':sleep&&!hover?'sleep':'ready'
  const status=s.confirm?s.confirm+tr(' 个任务待确认'):s.count?s.count+tr(' 个任务进行中'):tr(ended==='error'?'任务失败':ended==='done'?'已完成':'')
  const desc=n?.intentDraft?tr('意图锁'):tr({done:'任务已完成',error:'任务失败',approval:'等待你的确认',queued:'任务排队中',running:'运行中',stopped:'任务已停止',stopping:'正在停止'}[n?.status])
  const step=v=>P(tasks[(pos+v+tasks.length)%tasks.length].turn)
  return <>
  {n&&<div className="bubble">
    <button key={n.turn} className="notice" title="回复此任务" onClick={async()=>{
      const r=await call('notice',{id:n.id,turn:n.turn})
      if(r?.error)W(r.error)
    }}>
      <div><i className={n.status}/><strong>{n.title||desc}</strong><time>{clockText(n.start,n.end)}</time></div>
      <span>{error||(n.title?desc+' · ':'')+(n.text||tr('回复此任务'))}</span>
    </button>
    {tasks.length>1&&<div className="cycle">
      <small>{pos+1} / {tasks.length}</small>
      <button title="上一项任务" onClick={()=>step(-1)}><ChevronLeft/></button>
      <button title="下一项任务" onClick={()=>step(1)}><ChevronRight/></button>
    </div>}
  </div>}
  <button className={'cat '+pose} title={name+(status?' · '+status:'')+'\n单击对话 · 拖动挪位 · 右键菜单'+'\n'+tr('按住 Shift 摸摸头')} aria-label={avatar!==defaultAvatar||s.look?.name?name+' · '+tr('对话'):tr('与小红对话')}
    onPointerEnter={()=>H(true)} onPointerLeave={()=>H(false)}
    onPointerDown={e=>move(e,'start')} onPointerMove={e=>move(e,'move')} onPointerUp={e=>move(e,'drop')}
    onLostPointerCapture={e=>move(e,'cancel')} onPointerCancel={e=>move(e,'cancel')}
    onClick={e=>{if(e.detail===0&&!e.nativeEvent.pointerType)call('toggle')}}
    onContextMenu={e=>{e.preventDefault();call('menu')}}>
    {avatar?<img draggable="false" src={portrait(avatar)} alt={name}/>:<>
    <img draggable="false" src="./xiaoju.webp" alt="" hidden={pose!=='ready'}/>
    <img draggable="false" src="./xiaoju-work.webp" alt="" hidden={pose!=='work'}/>
    <img draggable="false" src="./xiaoju-sleep.webp" alt="" hidden={pose!=='sleep'}/></>}
    {!!heart&&<Heart key={heart} className="petHeart" fill="currentColor"/>}
    {s.confirm?<span className="alert"><ShieldAlert/></span>:
      s.count?<span className="busy">{s.count>1?s.count:<><i/><i/><i/></>}</span>:
      ended==='error'?<span className="error"><TriangleAlert/></span>:
      ended==='done'?<span className="done"><Check/></span>:
      hover&&!s.open?<span><MessageCircle/></span>:pose==='sleep'?<b>z<sup>z</sup></b>:null}
  </button>
  <div className={'dock '+(s.bar?'shown':'folded')}>
    {s.bar&&<><button title="快捷对话" onClick={()=>call('toggle')}><SquarePen/></button>
    <button title="语音输入" onClick={()=>call('dictate')}><AudioLines/></button></>}
    <button aria-expanded={!!s.bar} title={s.bar?'收起工具栏':'展开工具栏'} onClick={()=>call('bar')}>{s.bar?<ChevronUp/>:<ChevronDown/>}</button>
  </div></>
}
createRoot(document.getElementById('app')).render(<Cat/>)
