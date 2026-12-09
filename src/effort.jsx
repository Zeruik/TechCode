import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ChevronRight,RotateCcw} from 'lucide-react'
import {tr} from './i18n.mjs'
import {sliderLevels,effortLabels} from './providers.mjs'
import './effort.css'

export function EffortSlider({list,value,defaultValue,model,save,models}){
  const levels=sliderLevels(list),max=levels.length-1
  const [preview,show]=useState(value),slider=useRef()
  const index=Math.max(0,levels.indexOf(preview))
  // The visual effect follows the actual number of levels the provider reports,
  // not a hard-coded ladder: higher tiers glow, flow and pulse more strongly.
  const tier=!max?'fixed':index===0?'off':index===max?'max':index/max<0.5?'low':'high'
  const name=id=>tr(effortLabels[id]||id,'reasoning')
  const label=name(levels[index])
  const reset=tr('恢复默认档位')
  const hint=tr('更高强度可能耗时更长、消耗更多令牌。')
  useLayoutEffect(()=>show(value),[value])
  async function commit(id){
    show(id)
    if(id!==value&&!await save(id))show(value)
  }
  // Native change fires once when a drag ends. React's onChange follows
  // input events, which would write every intermediate step to disk.
  useLayoutEffect(()=>{
    const range=slider.current
    if(!range)return
    const change=e=>commit(levels[Number(e.target.value)])
    range.addEventListener('change',change)
    return ()=>range.removeEventListener('change',change)
  })
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>slider.current?.focus({preventScroll:true}))
    return ()=>cancelAnimationFrame(frame)
  },[])
  return <div className="effortCard">
    <div className="effortHead">
      <span aria-hidden="true"/>
      <div className="effortInfo">
        <strong>{label}</strong>
        <button className="effortModel" aria-label="切换模型" title={model} onClick={models}>
          <span className="truncate">{model}</span><ChevronRight size={12}/>
        </button>
      </div>
      <button className="effortIcon" aria-label={reset} title={reset+' · '+name(defaultValue)}
        disabled={!max||defaultValue===value} onClick={()=>commit(defaultValue)}><RotateCcw size={15}/></button>
    </div>
    {max?<div className="effortRail" data-tier={tier} style={{'--level':index/max}}>
      <span className="effortFill" aria-hidden="true"/>
      <span className="effortTicks" aria-hidden="true">
        {levels.map((id,i)=><i key={id} style={{left:i/max*100+'%'}} className={i<index?'filled':''}/>)}
      </span>
      <input type="range" ref={slider} min="0" max={max} step="1" value={index}
        aria-valuetext={label} aria-label="思考强度" aria-description={hint} title={hint}
        onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown')e.stopPropagation()}}
        onChange={e=>show(levels[Number(e.target.value)])} onPointerCancel={()=>show(value)}/>
    </div>:<div className="effortFixed">未检测到可调档位。</div>}
  </div>
}
