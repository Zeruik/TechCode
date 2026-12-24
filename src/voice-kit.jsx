import {useEffect,useRef,useState} from 'react'
import {Check,Download} from 'lucide-react'
import {tr} from './i18n.mjs'

const labels={checking:'正在校验文件',receiving:'正在下载',unpacking:'正在解压',loading:'正在加载本机模型',ready:'中文复核已就绪',
  off:'中文复核',missing:'中文复核'}

export function CaptionKit({rpc,live,busy}){
  const [info,set]=useState({phase:'off'})
  const generation=useRef(0)
  const {phase,bytes,total}=info
  function change(action){
    const current=++generation.current
    rpc('kit',{action,confirmed:action==='load'||action==='download'}).then(value=>{
      if(generation.current===current)set(value)
    }).catch(()=>{if(generation.current===current)set({phase:'failed'})})
  }
  useEffect(()=>{
    if(['off','missing','failed'].includes(phase))return
    const timer=setTimeout(()=>change('status'),phase==='ready'?3500:500)
    return ()=>clearTimeout(timer)
  },[info])
  useEffect(()=>()=>{generation.current++},[])
  const idle=phase==='off'
  if(phase==='failed')return <div className="roomBar roomKit" role="alert">
    <small>复核中断，中文短句需手动核对。</small>
    {!live&&!busy&&<>
      <button onClick={()=>change('load')}>重试</button>
      <button onClick={()=>change('off')}>关闭复核</button>
    </>}
  </div>
  if((idle||phase==='missing')&&(live||busy))return null
  return <div className="roomBar roomKit">
    {idle?<><button onClick={()=>change('load')}>启用中文复核</button>
      <small>用第二个本机模型比对短句，听法不同时由你核对。</small></>:
    phase==='missing'?<>
      <small>从 GitHub 下载 Zipformer 中文模型，约 287 MB。校验后仅在电脑上识别，语音不会上传。</small>
      <button onClick={()=>change('download')}><Download size={14}/>下载并启用</button>
      <button onClick={()=>change('off')}>取消</button>
    </>:<>
      <span>{phase==='ready'&&<Check size={14}/>}{tr(labels[phase])}{total?' '+Math.floor(100*bytes/total)+'%':''}</span>
      <button onClick={()=>change('off')}>{phase==='ready'?'关闭复核':'取消'}</button>
    </>}
  </div>
}
