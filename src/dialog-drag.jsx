import {useLayoutEffect,useRef} from 'react'
import {tr} from './i18n.mjs'
import './dialog-drag.css'
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n))
// Offset from the layout-chosen center so different dialog sizes and resizes keep their natural positions.
export function useDialogDrag(ref){
  const offset=useRef({x:0,y:0}),drag=useRef(null)
  function move(x,y){
    const el=ref.current
    if(!el)return
    const r=el.getBoundingClientRect(),baseX=r.left-offset.current.x,baseY=r.top-offset.current.y
    const left=clamp(baseX+x,6,innerWidth-r.width-6)
    const top=clamp(baseY+y,Math.min(38,Math.max(4,innerHeight-r.height-4)),innerHeight-r.height-4)
    offset.current={x:Math.round(left-baseX),y:Math.round(top-baseY)}
    el.style.setProperty('--dialog-x',offset.current.x+'px')
    el.style.setProperty('--dialog-y',offset.current.y+'px')
  }
  useLayoutEffect(()=>{
    const fit=()=>{if(offset.current.x||offset.current.y)move(offset.current.x,offset.current.y)}
    const ro=new ResizeObserver(fit)
    ro.observe(ref.current);window.addEventListener('resize',fit)
    return ()=>{ro.disconnect();window.removeEventListener('resize',fit)}
  },[])
  const directions={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}
  const end=()=>{drag.current=null;ref.current?.removeAttribute('data-moving')}
  const title=tr('可拖动标题。方向键移动，Home 居中。')
  return {
    heading:{tabIndex:0,title,'aria-description':title,onKeyDown:e=>{
      if(e.altKey||e.ctrlKey||e.metaKey)return
      if(e.key==='Home'){e.preventDefault();move(0,0);return}
      const d=directions[e.key]
      if(d){e.preventDefault();e.stopPropagation();const step=e.shiftKey?2:18;move(offset.current.x+d[0]*step,offset.current.y+d[1]*step)}
    }},
    handle:{onDoubleClick:e=>{if(!e.target.closest('button,a,input,select,textarea'))move(0,0)},
      onPointerDown:e=>{
        if(!e.isPrimary||e.button!==0||e.target.closest('button,a,input,select,textarea'))return
        drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,...{atX:offset.current.x,atY:offset.current.y}}
        e.currentTarget.setPointerCapture(e.pointerId)
        ref.current.dataset.moving=''
      },onPointerMove:e=>{
        const d=drag.current
        if(d?.id===e.pointerId)move(d.atX+e.clientX-d.x,d.atY+e.clientY-d.y)
      },onPointerUp:end,onPointerCancel:end,onLostPointerCapture:end}
  }
}
