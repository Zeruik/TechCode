import {useEffect,useState,useRef} from 'react'
import {ClipEditor} from './clip-editor.jsx'
import {us} from './video-edits.mjs'
import {basename} from './widgets.jsx'
function frame(v,edge){
  const canvas=document.createElement('canvas'),scale=Math.min(1,edge/Math.max(v.videoWidth,v.videoHeight))
  canvas.width=Math.max(1,Math.round(v.videoWidth*scale))
  canvas.height=Math.max(1,Math.round(v.videoHeight*scale))
  canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height)
  return canvas
}
export function Video({file,name,onFrame,covered,poster}){
  const [source,setSource]=useState(''),[failed,setFailed]=useState(false)
  const [duration,setDuration]=useState(0)
  const player=useRef(null),[ready,setReady]=useState(false)
  useEffect(()=>{
    const pause=()=>{if(document.hidden||covered)player.current?.pause()}
    pause()
    document.addEventListener('visibilitychange',pause)
    return ()=>document.removeEventListener('visibilitychange',pause)
  },[covered])
  useEffect(()=>{
    const url=URL.createObjectURL(file)
    setDuration(0);setReady(false);setFailed(false);setSource(url)
    return ()=>URL.revokeObjectURL(url)
  },[file])
  // A poster belongs to the explicit phone share only, never to the prompt.
  useEffect(()=>{
    if(!poster||!source||!ready||failed)return
    poster.current=()=>{
      const v=player.current
      if(v?.src!==source||!v.videoWidth||!v.videoHeight||v.readyState<2)return
      try{
        const raw=frame(v,144).toDataURL('image/png').split(',')[1]
        if(raw?.length<=65536)return raw
      }catch{}
    }
    return ()=>{poster.current=null}
  },[poster,source,ready,failed])
  function capture(){
    const v=player.current
    if(!v?.videoWidth||!v.videoHeight||v.readyState<2)return
    const canvas=frame(v,1280)
    onFrame({name:basename(name).slice(0,180)+'-'+v.currentTime.toFixed(2)+'s.jpg',image:canvas.toDataURL('image/jpeg',0.88).split(',')[1]})
  }
  // A local container can reach loadeddata with only an audio decoder.
  function firstFrame({currentTarget:v}){
    if(v!==player.current)return
    if(!v.videoWidth||!v.videoHeight){
      setFailed(true)
      return
    }
    setDuration(us(v.duration))
    setReady(true)
  }
  return <><div className="paperWell videoWell">{failed?<p>当前播放器无法解码此视频。请用兼容的播放器打开原件。</p>:source&&<video
    key={source} ref={player} controls preload={onFrame?'auto':'metadata'} aria-label={basename(name)} src={source}
    onDurationChange={e=>setDuration(us(e.currentTarget.duration))}
    onLoadedMetadata={({currentTarget:v})=>{
      if(!v.videoWidth||!v.videoHeight)v.preload='auto'
    }}
    onLoadedData={firstFrame} onError={()=>setFailed(true)} style={{maxWidth:'100%',maxHeight:'78vh'}}/>}</div>
    {onFrame&&!failed&&<button disabled={!ready} onClick={capture}>将当前画面加入草稿</button>}
    {ready&&!failed&&duration>0&&<ClipEditor key={source+'-'+duration} file={file} player={player} covered={covered} durationUs={duration}/>}</>
}
