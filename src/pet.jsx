import {useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Check,MessageCircle,ShieldAlert,TriangleAlert,SquarePen,AudioLines,ChevronUp,ChevronDown} from 'lucide-react'
import './pet.css'

const call=(op,data)=>window.desktop.call(op,data)
function Cat(){
  const [s,S]=useState({}),[hover,H]=useState(false),[sleep,Z]=useState(false),[ended,E]=useState('')
  const pointer=useRef(null)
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
      pointer.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);E('')
    }
    if(pointer.current!==e.pointerId)return
    if(phase==='drop'||phase==='cancel')pointer.current=null
    call('drag',{x:e.screenX,y:e.screenY,phase})
  }
  const pose=s.count&&!s.confirm?'work':sleep&&!hover?'sleep':'ready'
  const status=s.confirm?s.confirm+' 个任务待确认':s.count?s.count+' 个任务进行中':ended==='error'?'任务失败':ended==='done'?'已完成':''
  const n=s.notice,desc={done:'任务已完成',error:'任务失败',approval:'等待你的确认',queued:'任务排队中',running:status,stopped:'任务已停止',stopping:'正在停止'}[n?.status]
  return <>
  {n&&<button className="bubble" onClick={()=>call('notice',{id:n.id})}>
    <strong><i className={n.status}/>{n.title||desc}</strong>
    <span>{n.title?desc+' · ':''}{n.text||'点击查看对话'}</span>
  </button>}
  <button className={'cat '+pose} title={'小橘'+(status?' · '+status:'')+'\n单击对话 · 拖动挪位 · 右键菜单'} aria-label="与小橘对话"
    onPointerEnter={()=>H(true)} onPointerLeave={()=>H(false)}
    onPointerDown={e=>move(e,'start')} onPointerMove={e=>move(e,'move')} onPointerUp={e=>move(e,'drop')}
    onLostPointerCapture={e=>move(e,'cancel')} onPointerCancel={e=>move(e,'cancel')}
    onClick={e=>{if(e.detail===0&&!e.nativeEvent.pointerType)call('toggle')}}
    onContextMenu={e=>{e.preventDefault();call('menu')}}>
    <img draggable="false" src="./xiaoju.webp" alt="" hidden={pose!=='ready'}/>
    <img draggable="false" src="./xiaoju-work.webp" alt="" hidden={pose!=='work'}/>
    <img draggable="false" src="./xiaoju-sleep.webp" alt="" hidden={pose!=='sleep'}/>
    {s.confirm?<span className="alert"><ShieldAlert/></span>:
      s.count?<span className="busy">{s.count>1?s.count:<><i/><i/><i/></>}</span>:
      ended==='error'?<span className="error"><TriangleAlert/></span>:
      ended==='done'?<span className="done"><Check/></span>:
      hover&&!s.open?<span><MessageCircle/></span>:pose==='sleep'?<b>z<sup>z</sup></b>:null}
  </button>
  <div className="dock">
    {s.bar&&<><button title="快捷对话" onClick={()=>call('toggle')}><SquarePen/></button>
    <button title="语音输入" onClick={()=>call('dictate')}><AudioLines/></button></>}
    <button title={s.bar?'收起工具栏':'展开工具栏'} onClick={()=>call('bar')}>{s.bar?<ChevronUp/>:<ChevronDown/>}</button>
  </div></>
}
createRoot(document.getElementById('app')).render(<Cat/>)
