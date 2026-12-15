import {useState,useRef,useEffect} from 'react'
import {Scissors,Trash2,Plus} from 'lucide-react'
import {call, IconBtn} from './widgets.jsx'
import {tr} from './i18n.mjs'
import {us,seconds,stamp,editList,checkCut,identify,maxClip} from './video-edits.mjs'
import {encodeVideo,listenForMarks} from './video-preview.mjs'

const soundNames={tap:'短促敲击',key:'高频短响',tone:'稳定音调',low:'低频响动',rustle:'摩擦声',burst:'气流声',other:'其他声响'}

export function ClipEditor({file,durationUs,player,covered}) {
  const [start,begin]=useState('0'), [end,finish]=useState(String(seconds(durationUs)))
  const [muted,mute]=useState(false), [cues,list]=useState([]), [text,caption]=useState('')
  const [phase,status]=useState(''), [note,tell]=useState(''), [playing,play]=useState(false)
  const [track,plot]=useState(null)
  const active=useRef(null), stop=useRef(null), item=useRef(null)
  const startUs=start.trim()?us(Number(start)):NaN,endUs=end.trim()?us(Number(end)):NaN
  const valid=Number.isSafeInteger(startUs)&&Number.isSafeInteger(endUs)&&startUs>=0&&endUs>startUs&&endUs<=durationUs
  const progress=valid?{left:startUs/durationUs*100+'%',width:(endUs-startUs)/durationUs*100+'%'}:{display:'none'}
  function reset() {
    stop.current?.()
    active.current?.abort()
    active.current=null
    plot(null)
    status('')
  }
  useEffect(()=>{if(covered)reset()},[covered])
  useEffect(()=>()=>{stop.current?.();active.current?.abort()},[])
  useEffect(()=>{plot(null)},[startUs,endUs])
  function locate(atUs){
    if(covered||active.current||document.hidden||!player.current)return
    stop.current?.()
    player.current.pause()
    player.current.currentTime=seconds(atUs)
  }
  function preview() {
    if (playing) return stop.current?.()
    const v=player.current
    if (!valid || !v || covered) return
    const old=v.muted
    v.pause()
    v.muted=muted
    v.currentTime=seconds(startUs)
    let frame=0
    const done=()=>{
      if (stop.current!==done) return
      stop.current=null
      v.removeEventListener('pause',done)
      v.removeEventListener('ended',done)
      cancelAnimationFrame(frame)
      v.pause()
      v.muted=old
      play(false)
    }
    const check=()=>{
      if(document.hidden || v.currentTime>=seconds(endUs) || v.currentTime<seconds(startUs)-0.02) return done()
      frame=requestAnimationFrame(check)
    }
    stop.current=done
    play(true)
    v.play().then(()=>{
      if(stop.current!==done)return
      v.addEventListener('pause',done)
      v.addEventListener('ended',done)
      check()
    }).catch(done)
  }
  function mark(set) {
    stop.current?.()
    const v=player.current
    v.pause()
    set(String(seconds(Math.min(durationUs,us(v.currentTime)))))
    tell('')
  }
  function add() {
    const atUs=us(player.current.currentTime)
    if(!text.trim()||atUs<0||atUs>=durationUs||cues.some(c=>c.atUs===atUs))
      return tell(tr('请选择不同的字幕时间点。'))
    list([...cues,{atUs,text:text.trim()}].sort((a,b)=>a.atUs-b.atUs))
    caption('');tell('')
  }
  async function action(op) {
    if(active.current || covered || document.hidden)return
    if(op!=='scan' && text.trim())return tell(tr('请先添加或清空字幕。'))
    stop.current?.()
    player.current.pause()
    const ctrl=active.current=new AbortController()
    const current=()=>active.current===ctrl && !ctrl.signal.aborted && item.current?.open && !document.hidden
    status(tr('核对原片'));tell('')
    try {
      const source=await identify(file,durationUs)
      if(!current())return
      if(op==='scan'){
        plot(null)
        const selected=editList({source,startUs,endUs,muted:false,cues:[]})
        checkCut(selected)
        status(tr('正在定位声音'))
        const result=await listenForMarks(file,selected,ctrl.signal)
        if(!current())return
        if(result.noTrack)tell(tr('没有音轨。'))
        else if(!result.marks.length)tell(tr('没有发现明显声响。'))
        else plot(result)
        return
      }
      if(op==='read') {
        plot(null)
        const result=await call('videoCopy',{op,payload:source})
        if(!current()||!result)return
        begin(String(seconds(result.startUs)));finish(String(seconds(result.endUs)))
        mute(result.muted);list(result.cues);caption('');tell(tr('已从清单恢复。'))
        return
      }
      const plan=editList({source,startUs,endUs,muted,cues})
      let data=plan, detail=''
      if(op==='webm') {
        checkCut(plan)
        status(tr('正在本地导出'))
        const result=await encodeVideo(file,plan,ctrl.signal,p=>{
          if(current())status(p.stage==='checking'?tr('正在解码核对'):tr('正在本地导出')+' '+p.percent+'%')
        })
        if(!current())return
        data=result.bytes
        detail=' · '+stamp(us(result.summary.end))+' · '+(result.summary.audioEnd===null?tr('无音轨'):'Opus')
      }
      if(!current())return
      status(tr('选择新副本的保存目录'))
      const receipt=await call('videoCopy',{op,payload:data})
      if(!current())return
      if(receipt)tell(tr('副本已读回')+' · '+receipt.name+detail)
    } catch(error) {if(current())tell(tr(error.message))}
    finally {if(active.current===ctrl){active.current=null;status('')}}
  }
  if(file.size>maxClip || !Number.isSafeInteger(durationUs) || durationUs<1) return null
  const busy=!!phase
  return <details className="clipEdits" ref={item} onToggle={e=>{if(!e.currentTarget.open)reset()}}>
    <summary><Scissors size={14}/> 剪辑副本 {valid&&<time>{stamp(endUs-startUs)}</time>}</summary>
    <div className="clipPlan">
      <div className="cutRange" aria-hidden="true"><i style={progress}/></div>
      <fieldset disabled={busy||playing}>
        <div className="cutFields">
          <label>入点（秒）<input type="number" min="0" step="0.001" max={seconds(durationUs)} value={start}
            onChange={e=>{begin(e.target.value);tell('')}}/><button onClick={()=>mark(begin)}>设为入点</button></label>
          <label>出点（秒）<input type="number" min="0" step="0.001" max={seconds(durationUs)} value={end}
            onChange={e=>{finish(e.target.value);tell('')}}/><button onClick={()=>mark(finish)}>设为出点</button></label>
        </div>
        <label className="clipMute"><input type="checkbox" checked={muted} onChange={e=>{mute(e.target.checked);tell('')}}/> 静音副本</label>
        <div className="cueRow">
          <input aria-label="时间码字幕" placeholder="在当前时间添加字幕" value={text} maxLength={180} onChange={e=>caption(e.target.value)}/>
          <IconBtn label="添加字幕" icon={Plus} disabled={!text.trim()||cues.length>=60} onClick={add}/>
        </div>
        {cues.map(c=><div key={c.atUs} className="cueRow">
          <button onClick={()=>{player.current.pause();player.current.currentTime=seconds(c.atUs)}}>{stamp(c.atUs)}</button>
          <span>{c.text}</span><IconBtn label="删除字幕" icon={Trash2} onClick={()=>{list(cues.filter(v=>v!==c));tell('')}}/>
        </div>)}
        <div className="clipSounds">
          <button onClick={()=>action('scan')} disabled={!valid}>{tr('按声音定位')}</button>
          {track&&<span aria-hidden="true">{track.marks.length}{track.more?'+':''}</span>}
        </div>
        <small>{tr('仅在本机分析所选原片音轨，不开麦。声音标记是估计，不会触发指令。')}</small>
        {!!track?.marks.length&&<ol className="soundMarks" aria-label={tr('按声音定位')}>
          {track.marks.map(m=><li key={m.atUs}>
            <button type="button" onClick={()=>locate(m.atUs)} title={tr('跳至该处')}>
              <time>{stamp(m.atUs)}</time><span>{tr(soundNames[m.shape])}</span>
            </button>
            <IconBtn icon={Trash2} size={13} label={tr('移除标记')+' '+stamp(m.atUs)}
              onClick={()=>plot({...track,marks:track.marks.filter(row=>row!==m)})}/>
          </li>)}
        </ol>}
        {track?.more&&<small>{tr('声响过多，请缩短区间。')}</small>}
      </fieldset>
      {!valid&&<span role="alert">出点应晚于入点且不能超过原片时长。</span>}
      <div className="clipActions">
        <button disabled={!valid||busy} onClick={preview}>{playing?'停止预览':'预览片段'}</button>
        <button disabled={busy||playing||!valid} onClick={()=>action('tcclip')}>保存清单</button>
        <button disabled={busy||playing||!!text.trim()} onClick={()=>action('read')}>打开剪辑清单</button>
        <button className="cutExport" disabled={busy||playing||!valid} onClick={()=>action('webm')}>另存 WebM</button>
        {busy&&<button onClick={reset}>取消</button>}
      </div>
      <div role="status">{phase||note}</div>
      <small>原片不变。时间码字幕仅写入清单，关闭前请保存。</small>
      <small>可导出 0.25–60 秒的 SDR 片段，输出 VP9，保留音轨时采用 Opus。旋转或不支持的素材请保存清单。</small>
    </div>
  </details>
}
