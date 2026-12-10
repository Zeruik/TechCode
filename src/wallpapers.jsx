import {useLayoutEffect,useRef,useState} from 'react'
import {Check,ChevronRight,CalendarDays,ImageOff,Image as Picture,ImagePlus,RotateCcw,Trash2} from 'lucide-react'
import {tr} from './i18n.mjs'
import {dimensions,safeArea,strippedWebP,strippedPNG,wallMaxBytes,wallMaxEdge} from './wall-image.mjs'
import {artStyle,wallpapers,currentWall,wallLevel,surfaceLevel,privateID,glassLevel} from './wallpapers.mjs'
import './wallpapers.css'

const ranges=[
  ['wall','壁纸不透明度'],['cards','输入框与卡片'],['left','左侧面板'],['right','右侧面板'],['messages','助手消息'],['user','我的消息'],['tools','消息工具条与状态栏'],['editor','代码编辑器'],['terminal','终端面板']
]
const prop=k=>'--'+k+'-opacity'
const level=(s,k)=>k==='wall'?wallLevel(s?.wallOpacity):surfaceLevel(k,s?.wallSurface?.[k])
function name(id){
  return tr(id==='private'?'本机图片':id==='daily'?'每天轮换':wallpapers.find(row=>row[0]===id)?.[1]||'无壁纸')
}
export function useWallpaper(s){
  useLayoutEffect(()=>{
    const root=document.documentElement
    const paint=()=>{
      const id=currentWall(s?.wallpaper)
      root.dataset.wall=id
      root.dataset.liquid=s?.glass&&s.liquidGlass?'on':'off'
      const style=artStyle(id,false,s?.privateWall)
      for(const k of ['--wall-art','--wall-focus'])root.style.setProperty(k,style[k]||'')
      for(const [k] of ranges)root.style.setProperty(prop(k),level(s,k)+'%')
      const g=s?.glassSurface||{}
      for(const k of ['left','right','cards'])root.style.setProperty('--glass-'+k,glassLevel(k,g[k])+'%')
      root.style.setProperty('--glass-blur',glassLevel('blur',g.blur)+'px')
    }
    paint()
    if(s?.wallpaper==='daily'){const timer=setInterval(paint,60000);return ()=>clearInterval(timer)}
  },[s?.wallpaper,s?.wallOpacity,s?.privateWall,s?.glass,s?.liquidGlass,s?.wallSurface?.left,s?.wallSurface?.right,s?.wallSurface?.cards,
    s?.wallSurface?.messages,s?.wallSurface?.user,s?.wallSurface?.tools,s?.wallSurface?.editor,s?.wallSurface?.terminal,
    s?.glassSurface?.left,s?.glassSurface?.right,s?.glassSurface?.cards,s?.glassSurface?.blur])
}
function GlassRange({s,act,k,label}){
  const value=glassLevel(k,s?.glassSurface?.[k]),ref=useRef(value),[density,D]=useState(value)
  useLayoutEffect(()=>{D(value);if(ref.current)ref.current.value=value},[value])
  const preview=n=>{
    D(n)
    document.documentElement.style.setProperty(k==='blur'?'--glass-blur':'--glass-'+k,n+(k==='blur'?'px':'%'))
  }
  return <label className="wallRange"><span>{tr(label)}</span>
    <input ref={ref} type="range" min={k==='blur'?0:20} max={k==='blur'?60:100} step="1" defaultValue={value}
      onInput={e=>preview(Number(e.target.value))}
      onPointerUp={e=>act('glassSurface',{key:k,value:Number(e.target.value)})}
      onKeyUp={e=>act('glassSurface',{key:k,value:Number(e.target.value)})}/>
    <output>{density}{k==='blur'?'px':'%'}</output>
  </label>
}
export function SurfaceLook({s,act}){
  const active=s.glass?s.liquidGlass?2:1:0
  return <>
    <div className="visualSwitch seg">{['TechCode','毛玻璃','液态玻璃'].map((label,i)=>
      <button key={i} className={active===i?'current':''} aria-pressed={active===i}
        onClick={()=>act('glass',{value:i>0,liquid:i===2})}>{tr(label)}</button>)}</div>
    {active>0&&<div className="glassControls wallControls">
      <GlassRange s={s} act={act} k="left" label="左侧面板"/>
      <GlassRange s={s} act={act} k="right" label="右侧面板"/>
      <GlassRange s={s} act={act} k="cards" label="输入框与卡片"/>
      <GlassRange s={s} act={act} k="blur" label="模糊强度"/>
    </div>}
  </>
}
export function WallShortcut({s,onClick}){
  const id=currentWall(s.wallpaper)
  return <button className="wallShortcut" onClick={onClick}>
    <i className="wallThumb" data-wall={id} style={artStyle(id,true,s.privateWall)}>{id==='off'&&<Picture size={20}/>}</i>
    <strong>{tr('工作区壁纸')}</strong><span className="spacer"/>
    <span>{name(s.wallpaper)}</span><ChevronRight size={16}/>
  </button>
}
function Opacity({s,act,k,label,disabled}){
  const value=level(s,k),ref=useRef(),lastInput=useRef(null),saving=useRef(false),pending=useRef(null),[density,D]=useState(value)
  const change=n=>{D(n);document.documentElement.style.setProperty(prop(k),n+'%')}
  useLayoutEffect(()=>{
    if(lastInput.current==null||value===lastInput.current){
      ref.current.value=value;D(value)
    }
  },[value])
  useLayoutEffect(()=>{
    const slider=ref.current
    const save=async()=>{
      pending.current=lastInput.current??Number(slider.value)
      if(saving.current)return
      saving.current=true
      try{
        while(pending.current!=null){
          const n=pending.current;pending.current=null
          const result=await act(k==='wall'?'wallOpacity':'wallSurface',{key:k,value:n})
          if(ref.current&&lastInput.current===n){
            lastInput.current=null
            ref.current.value=result?n:value;change(result?n:value)
          }
        }
      }finally{saving.current=false}
    }
    slider.addEventListener('change',save)
    return ()=>slider.removeEventListener('change',save)
  },[act,value,k])
  return <label className="wallRange"><span>{tr(label)}</span>
    <input ref={ref} data-opacity={k} type="range" min={k==='wall'?1:50} max="100" step="1" disabled={disabled} aria-label={tr(label)}
      defaultValue={value} onInput={e=>{lastInput.current=Number(e.target.value);change(lastInput.current)}}
      onPointerCancel={()=>{lastInput.current=null;ref.current.value=value;change(value)}}/>
    <output>{disabled?'—':density+'%'}</output>
  </label>
}
// Decode as a raster in the isolated renderer, strip metadata and downsample large photos locally.
async function raster(file){
  if(file.size>wallMaxBytes)throw Error()
  const head=new Uint8Array(await file.slice(0,1048576).arrayBuffer())
  if(!safeArea(...dimensions(head)))throw Error()
  const bitmap=await createImageBitmap(file)
  try{
    if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>50000000)throw Error()
    const scale=Math.min(1,wallMaxEdge/Math.max(bitmap.width,bitmap.height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale))
    const ctx=canvas.getContext('2d')
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
    const encode=(type,quality)=>new Promise(ok=>canvas.toBlob(ok,type,quality))
    const lossless=await encode('image/png')
    if(lossless&&lossless.size<=wallMaxBytes)return strippedPNG(new Uint8Array(await lossless.arrayBuffer()))
    for(const quality of [.98,.95,.91]){
      const blob=await encode('image/webp',quality)
      if(blob&&blob.size<=wallMaxBytes)return strippedWebP(new Uint8Array(await blob.arrayBuffer()))
    }
    throw Error()
  }finally{bitmap.close()}
}
export function WallpaperGallery({s,act,notify}){
  const id=s.wallpaper||'off',active=currentWall(id),local=privateID(s.privateWall)
  const picker=useRef(),[busy,B]=useState(false)
  const select=value=>act('wallpaper',{value})
  const choose=async e=>{
    const file=e.target.files[0];e.target.value=''
    if(!file)return
    B(true)
    try{const bytes=await raster(file);if(picker.current)await act('wallImage',{bytes})}
    catch{notify(tr('图片格式或大小不支持。'))}
    finally{B(false)}
  }
  return <section className="wallGallery">
    <div className="wallMode">
      <h3>{tr('工作区壁纸')}</h3>
      {[[ImageOff,'off'],[CalendarDays,'daily']].map(([Icon,k])=><button key={k} className="btn" aria-pressed={id===k} disabled={busy} onClick={()=>select(k)}><Icon size={15}/>{name(k)}</button>)}
      <input type="file" accept="image/png,image/jpeg,image/webp" hidden ref={picker} onChange={choose}/>
      <button className="btn" title={tr('仅保存在本机')+' · JPEG / PNG / WebP · 20 MB'} disabled={busy} onClick={()=>picker.current.click()}><ImagePlus size={15}/>{tr(local?'更换图片':'添加图片')}</button>
    </div>
    <div className="wallPreview" data-wall={active} style={artStyle(active,false,s.privateWall)} aria-hidden="true">
      <i><b>TechCode</b><em/><em/><em/></i>
      <span>{name(active)}</span>
      <i><em/><em/></i>
    </div>
    <div className="wallOptions">
      <div className="wallControls">{ranges.map(([k,label])=><Opacity key={k} {...{s,act,k,label}} disabled={id==='off'&&(k==='wall'||!s.glass)}/>)}</div>
      <button className="iconBtn" title="恢复默认" aria-label="恢复默认" onClick={()=>act('wallDefaults')} disabled={id==='off'&&!s.glass}><RotateCcw size={16}/></button>
    </div>
    <SurfaceLook s={s} act={act}/>
    {local&&<div className="localWallRow"><button className="btn" aria-pressed={id==='private'} disabled={busy} onClick={()=>select('private')}>
      <i className="wallThumb" style={artStyle('private',true,s.privateWall)}/>{name('private')}
    </button><small>{tr('仅保存在本机')}</small><button className="iconBtn" title="移除本机壁纸" aria-label="移除本机壁纸" disabled={busy} onClick={()=>act('wallImage',{bytes:null})}><Trash2 size={15}/></button></div>}
    <div className="wallGrid" role="group" aria-label="工作区壁纸">
      {wallpapers.map(([key])=><button key={key} aria-pressed={key===id} disabled={busy} onClick={()=>select(key)}>
        <i className="wallThumb" data-wall={key} style={artStyle(key,true)}>
          {key===id&&<Check aria-hidden size={20}/>}
        </i>
        <span>{name(key)}</span>
      </button>)}
    </div>
  </section>
}
