import {useState,useEffect,useRef} from 'react'
import {tr} from './i18n.mjs'

export function AppSound({rpc}){
  const epoch=useRef(0),[sources,list]=useState(null),[choice,choose]=useState('')
  const [phase,set]=useState('off'),[error,warn]=useState(''),[level,show]=useState(0)
  const [caption,display]=useState(null)
  function stop(message=''){
    epoch.current++
    display(null)
    rpc('unlisten').catch(()=>{})
    list(null);choose('');show(0);warn(message);set('off')
  }
  useEffect(()=>{
    const changed=()=>stop()
    navigator.mediaDevices?.addEventListener('devicechange',changed)
    return ()=>{
      epoch.current++
      navigator.mediaDevices?.removeEventListener('devicechange',changed)
    }
  },[])
  async function listenOnce(){
    const rev=epoch.current
    if(phase!=='live'||caption?.stage!=='consent')return
    display({stage:'listening'})
    try{
      const result=await rpc('appCaption',{id:choice,confirmed:true})
      if(rev!==epoch.current)return
      if(result.id!==choice)return stop('播放源已变化，请重新选择。')
      display({stage:'result',text:result.text})
    }catch{if(rev===epoch.current)display({stage:'result',text:''})}
  }
  async function open(){
    const rev=++epoch.current
    set('listing');warn('')
    try{
      const rows=await rpc('sources')
      if(rev!==epoch.current)return
      if(!rows.length)return stop('未找到能单独选择的应用，请打开播放窗口再试。')
      list(rows);set('select')
    }catch(e){if(rev===epoch.current)stop(e.message)}
  }
  async function start(){
    const rev=++epoch.current
    set('starting')
    try{
      const packet=await rpc('listen',{id:choice,confirmed:true})
      if(rev!==epoch.current)return
      if(packet.id!==choice)return stop('播放源已变化，请重新选择。')
      show(packet.level);set('live')
    }catch(e){if(rev===epoch.current)stop(e.message)}
  }
  useEffect(()=>{
    if(phase!=='live')return
    let timer,closed=false
    const rev=epoch.current
    async function poll(){
      try{
        const packet=await rpc('level',{id:choice})
        if(closed||rev!==epoch.current)return
        if(packet.id!==choice)return stop('播放源已变化，请重新选择。')
        show(packet.level)
        timer=setTimeout(poll,220)
      }catch{if(!closed&&rev===epoch.current)stop('应用声音已结束。需要时可重新选择。')}
    }
    poll()
    return ()=>{closed=true;clearTimeout(timer)}
  },[phase,choice])
  const label=row=>row.app+' · '+row.pid
  if(phase==='off')return <><button onClick={open}>应用声音</button>{error&&<small role="alert">{tr(error)}</small>}</>
  return <div className="soundSource">
    {phase==='select'?<>
      <small>仅在本机显示这个进程和子进程的音量，可能包括多个标签页。最长 5 分钟，不录音或转写。</small>
      <select aria-label="选择播放应用" value={choice} onChange={e=>choose(e.target.value)}>
        <option value="">选择应用和进程编号</option>
        {sources.map(row=><option key={row.id} value={row.id}>{label(row)}</option>)}
      </select>
      <button disabled={!choice} onClick={start}>开启音量表</button>
    </>:phase==='live'?<>
      <b>正在监听 · {label(sources.find(r=>r.id===choice))}</b>
      <meter aria-label="应用音量" min="0" max="10" value={level}/>
      {!caption&&<button onClick={()=>display({stage:'consent'})}>本机字幕</button>}
      {caption?.stage==='consent'&&<>
        <small>请先取得发言者同意。仅转写接下来 5 秒的应用声音。字幕仅供核对，不发给模型。</small>
        <button onClick={listenOnce}>同意并转写</button>
        <button onClick={()=>display(null)}>取消</button>
      </>}
      {caption?.stage==='listening'&&<small role="status">正在本机转写</small>}
      {caption?.stage==='result'&&<>
        <small className="soundWords" aria-live="polite" dir="auto">{caption.text||tr('未识别到清晰语音，请检查音源和本机听写语言。')}</small>
        <button onClick={()=>display(null)}>清除字幕</button>
      </>}
    </>:<span>{phase==='listing'?'查找播放应用…':'正在连接所选应用…'}</span>}
    <button onClick={()=>stop()}>{phase==='live'?'停止应用声音':'取消选择'}</button>
  </div>
}
