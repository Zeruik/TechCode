import {useLayoutEffect,useRef,useState} from 'react'
import {Check,ChevronRight,CalendarDays,ImageOff,Image as Picture} from 'lucide-react'
import {tr} from './i18n.mjs'
import {artStyle,wallpapers,currentWall,wallLevel} from './wallpapers.mjs'
import './wallpapers.css'

function name(id){
  return tr(id==='daily'?'每天轮换':wallpapers.find(row=>row[0]===id)?.[1]||'无壁纸')
}
export function useWallpaper(s){
  useLayoutEffect(()=>{
    const root=document.documentElement
    const paint=()=>{
      const id=currentWall(s?.wallpaper)
      root.dataset.wall=id
      const style=artStyle(id)
      for(const prop of ['--wall-art','--wall-focus'])root.style.setProperty(prop,style[prop]||'')
      root.style.setProperty('--wall-opacity',wallLevel(s?.wallOpacity)+'%')
    }
    paint()
    if(s?.wallpaper==='daily'){const timer=setInterval(paint,60000);return ()=>clearInterval(timer)}
  },[s?.wallpaper,s?.wallOpacity])
}
export function WallShortcut({s,onClick}){
  const id=currentWall(s.wallpaper)
  return <button className="wallShortcut" onClick={onClick}>
    <i className="wallThumb" data-wall={id} style={artStyle(id,true)}>{id==='off'&&<Picture size={20}/>}</i>
    <strong>{tr('对话壁纸')}</strong><span className="spacer"/>
    <span>{name(s.wallpaper)}</span><ChevronRight size={16}/>
  </button>
}
export function WallpaperGallery({s,act}){
  const id=s.wallpaper||'off',value=wallLevel(s.wallOpacity),active=currentWall(id)
  const range=useRef(),[density,D]=useState(value)
  useLayoutEffect(()=>{D(value)},[value])
  useLayoutEffect(()=>{
    const slider=range.current
    const save=()=>act('wallOpacity',{value:Number(slider.value)})
    slider.addEventListener('change',save)
    return ()=>slider.removeEventListener('change',save)
  },[act])
  const select=value=>act('wallpaper',{value})
  return <section className="wallGallery">
    <div className="wallMode">
      <h3>{tr('对话壁纸')}</h3>
      {[[ImageOff,'off'],[CalendarDays,'daily']].map(([Icon,k])=><button key={k} className="btn" aria-pressed={id===k} onClick={()=>select(k)}><Icon size={15}/>{name(k)}</button>)}
    </div>
    <div className="wallPreview" data-wall={active} style={{...artStyle(active),'--wall-opacity':density+'%'}}>
      <b>{name(active)}</b><span>TechCode</span>
    </div>
    <label className="wallRange"><span>{tr('壁纸不透明度')}</span>
      <input ref={range} type="range" min={1} max={100} step={1} disabled={id==='off'} value={density} onChange={e=>D(Number(e.target.value))}/>
      <output>{id==='off'?'—':density+'%'}</output>
    </label>
    <div className="wallGrid" role="group" aria-label="对话壁纸">
      {wallpapers.map(([key])=><button key={key} aria-pressed={key===id} onClick={()=>select(key)}>
        <i className="wallThumb" data-wall={key} style={artStyle(key,true)}>
          {key===id&&<Check aria-hidden size={20}/>}
        </i>
        <span>{name(key)}</span>
      </button>)}
    </div>
  </section>
}
