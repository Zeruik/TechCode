import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ChevronRight,RotateCcw} from 'lucide-react'
import {tr} from './i18n.mjs'
import {sliderLevels,effortLabels} from './providers.mjs'
import './effort.css'

export function EffortSlider({list,value,defaultValue,model,save,models}){
  const levels=sliderLevels(list),max=levels.length-1
  const [preview,show]=useState(value),slider=useRef(),inputIndex=useRef(null)
  const index=Math.max(0,levels.indexOf(preview))
  // The visual effect follows the actual number of levels the provider reports,
  // not a hard-coded ladder: higher tiers glow, flow and pulse more strongly.
  const level=max>0?index/max:0
  const active=level>0&&!['auto','none'].includes(levels[index])
  const named={minimal:'low',low:'low',enabled:'medium',medium:'medium',high:'high',xhigh:'xhigh',max:'max',ultra:'max'}
  const tier=!max?'fixed':!active?'off':named[levels[index]]||['low','medium','high','xhigh','max'][Math.min(4,Math.ceil(level*5)-1)]
  const motion={'--level':level,'--sheen-time':(6.6-4.8*level).toFixed(2)+'s','--sheen-alpha':(.12+.5*level).toFixed(2)}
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
    // A controlled range can be restored between the native input and change.
    const input=e=>{inputIndex.current=Number(e.target.value)}
    const change=e=>{
      const next=inputIndex.current??Number(e.target.value)
      inputIndex.current=null
      commit(levels[next])
    }
    range.addEventListener('input',input,true)
    range.addEventListener('change',change)
    return ()=>{
      range.removeEventListener('input',input,true)
      range.removeEventListener('change',change)
    }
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
    {max?<div className="effortRail" data-tier={tier} data-active={active} style={motion}>
      <span key={levels[index]} className="effortFill" aria-hidden="true"/>
      <span className="effortTicks" aria-hidden="true">
        {levels.map((id,i)=><i key={id} style={{left:i/max*100+'%'}} className={i<index?'filled':''}/>)}
      </span>
      <input type="range" ref={slider} min="0" max={max} step="1" value={index}
        aria-valuetext={label} aria-label="思考强度" aria-description={hint} title={hint}
        onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown')e.stopPropagation()}}
        onChange={e=>show(levels[Number(e.target.value)])} onPointerCancel={()=>{inputIndex.current=null;show(value)}}/>
    </div>:<div className="effortFixed">未检测到可调档位。</div>}
  </div>
}
