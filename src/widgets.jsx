import {tr} from './i18n.mjs'
import {useDialogDrag} from './dialog-drag.jsx'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {X,Check,Copy} from 'lucide-react'

export const basename=p=>p?.split(/[\\/]/).filter(Boolean).at(-1) || ''
export const projectName=(s,p=s.project)=>p===s.project&&s.standalone||(!s.projects?.includes(p)&&s.history?.some(c=>c.standalone&&c.project===p))?tr('独立对话'):s.projectTitles?.[p]?.title||basename(p)
export const dots=(text,n=42)=>text?.length>n?text.slice(0,n-1)+'…':text
export async function call(op,data){
  const res=await window.desktop.call(op,data)
  if(res?.error)throw Error(res.error)
  return res.value
}
export function I({icon:Icon,size=17,...props}){
  return <Icon size={size} strokeWidth={1.7} aria-hidden="true" {...props}/>
}
export function IconBtn({icon,label,size=17,className='',...props}){
  return <button type="button" className={'iconBtn '+className} aria-label={label} title={label} {...props}><I icon={icon} size={size}/></button>
}
export function Logo({id,large=false}){
  const mark={glm:'Z',kimi:'K',minimax:'M',mimo:'mi',anthropic:'A',grok:'𝕏',relay:'↗'}
  if(mark[id])return <span aria-hidden="true" className={'logo vendorLogo '+id+(large?' large':'')}>{mark[id]}</span>
  return <img alt="" className={'logo '+id+(large?' large':'')} src={'./'+id+'.svg'}/>
}
export function CopyBtn({text,label='复制'}){
  const [copied,set]=useState(false)
  return <IconBtn size={15} icon={copied?Check:Copy} label={copied?'已复制':label} onClick={async()=>{
    await call('copy',{text});set(true);setTimeout(()=>set(false),1400)
  }}/>
}
export function Dialog({close,children,title,styleName=''}) {
  const wrap=useRef(),drag=useDialogDrag(wrap)
  useLayoutEffect(()=>{
    const el=wrap.current
    const mark=()=>{el.toggleAttribute('data-head-pinned',el.scrollTop>2);el.toggleAttribute('data-foot-pinned',el.scrollHeight-el.clientHeight-el.scrollTop>2)}
    const ro=new ResizeObserver(mark),mo=new MutationObserver(mark)
    ro.observe(el);mo.observe(el,{childList:true,subtree:true});el.addEventListener('scroll',mark,{passive:true});mark()
    return ()=>{ro.disconnect();mo.disconnect();el.removeEventListener('scroll',mark)}
  },[])
  useEffect(()=>{
    const focus=document.activeElement
    const panel=wrap.current
    if(!panel.contains(focus))panel.focus()
    const trap=e=>{
      if(e.key!=='Tab')return
      const focusable=Array.from(panel.querySelectorAll('input,textarea,button,[tabindex="0"],select')).filter(x=>x.offsetParent&&!x.disabled)
      if(e.shiftKey&&document.activeElement===focusable[0]){
        e.preventDefault();focusable.at(-1)?.focus()
      }else if(!e.shiftKey&&document.activeElement===focusable.at(-1)){
        e.preventDefault();focusable[0]?.focus()
      }
    }
    panel.addEventListener('keydown',trap)
    return ()=>{panel.removeEventListener('keydown',trap);focus?.focus()}
  },[])
  return <div className="scrim" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}>
    <section ref={wrap} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={'dialog '+styleName}>
      <header {...drag.handle}><h2 {...drag.heading}>{title}</h2><IconBtn icon={X} label="关闭" onClick={close}/></header>
      {children}
    </section>
  </div>
}
export function Pop({item,close,children}){
  const box=useRef()
  useLayoutEffect(()=>{
    const el=box.current
    function place(){
      const a=item.anchor.getBoundingClientRect()
      const view=window.innerHeight
      const below=view-a.bottom-20,above=a.top-53
      const up=below<el.scrollHeight&&above>below
      el.style.maxHeight=Math.max(150,up?above:below)+'px'
      el.style.top=(up?a.top-el.offsetHeight-7:a.bottom+7)+'px'
      let x=['model','row','actions'].includes(item.type)?a.right-el.offsetWidth:a.left
      el.style.left=Math.max(12,Math.min(x,window.innerWidth-el.offsetWidth-12))+'px'
    }
    place()
    function off(e){
      if(!el.contains(e.target)&&!item.anchor.contains(e.target))close()
    }
    window.addEventListener('pointerdown',off)
    window.addEventListener('resize',place)
    const ro=new ResizeObserver(()=>place())
    ro.observe(el)
    el.focus()
    return ()=>{window.removeEventListener('resize',place);window.removeEventListener('pointerdown',off);ro.disconnect()}
  },[item])
  return <section tabIndex={-1} className={'pop '+item.type+'Pop'} ref={box} onKeyDown={e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key))return
    e.preventDefault()
    const opts=[...box.current.querySelectorAll('button:not(:disabled)')]
    const pos=opts.indexOf(document.activeElement)
    opts[(pos+(e.key==='ArrowUp'?-1:1)+opts.length)%opts.length]?.focus()
  }}>{children}</section>
}
