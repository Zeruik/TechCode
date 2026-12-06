import {useEffect,useRef,useState} from 'react'
import {Mic,AudioLines,Square,LoaderCircle,X,Volume2} from 'lucide-react'
import {I,call,IconBtn} from './widgets.jsx'
import {voices,dynamicVoices,wave,voiceOptions,readable} from './audio.mjs'
import {providers} from './providers.mjs'
const rpc=(kind,a={})=>call('audio',{kind,...a})
let active
function own(fn){active?.();active=fn}
export function VoiceSettings({s,act,connect}){
  const v=voiceOptions(s.voice)
  const change=x=>act('voice',x)
  const [catalog,C]=useState({})
  const dynamic=dynamicVoices.includes(v.tts)&&s.saved[v.tts]
  async function update(refresh=false){
    const provider=v.tts
    try{C({provider,rows:await rpc('voices',{provider,refresh})})}
    catch(e){C({provider,error:e.message})}
  }
  useEffect(()=>{C({});if(dynamic&&s.autoModels)update()},[dynamic,v.tts,s.autoModels])
  const found=catalog.provider===v.tts?catalog:{}
  const list=new Map(found.rows||(voices[v.tts]||[]).map(k=>[k,k]))
  if(v.voice&&!list.has(v.voice))list.set(v.voice,v.voice)
  const vendors=Object.keys(voices).map(k=><option value={k} key={k}>{providers[k].brand}{!s.saved[k]?' · 未配置密钥':''}</option>)
  return <>
    <h3>语音输入</h3><div className="box">
      <div className="lineChoice"><span>转写服务</span><select aria-label="语音输入服务商" value={v.asr} onChange={e=>change({asr:e.target.value})}>
        <option value="">未启用</option>{vendors}</select></div>
      <p className="fine">点击麦克风后开始录音，最长 2 分钟。结束后发送给所选平台，识别结果只进入草稿。取消不上传。</p>
    </div>
    <div className="sectionTop"><h3>点击朗读</h3></div>
    <div className="box"><div className="lineChoice"><span>合成服务</span><select aria-label="朗读服务商" value={v.tts} onChange={e=>change({tts:e.target.value,voice:''})}>
      <option value="system">本机语音</option>{vendors}</select></div>
      {voices[v.tts]&&<div className="lineChoice"><span>音色</span><select value={v.voice} aria-label="音色" onChange={e=>change({voice:e.target.value})}>{[...list].map(([k,n])=><option key={k} value={k}>{n===k?k:n+' · '+k}</option>)}</select></div>}
      {dynamic&&<div className="subrow"><small>{found.error||''}</small><button className="link" onClick={()=>update(true)}>刷新列表</button></div>}
      <p className="fine">点击回复下方的喇叭才合成 AI 语音。长文分段播放，可随时停止。代码块会略过。</p>
    </div>
    <div className="sectionTop"><h3>服务与隐私</h3></div>
    <p className="muted">语音可独立选择平台。即使对话使用本机模型，云端语音仍会发送录音或所选回复，复用对应 API 密钥并按用量计费。录音不会另存到磁盘。</p>
    <div className="actionrow"><button className="btn" onClick={()=>connect(v.tts!=='system'&&!s.saved[v.tts]?v.tts:v.asr||'openai')}>管理密钥</button></div>
  </>
}
async function encode(blob){
  const ctx=new OfflineAudioContext(1,1,16000)
  const buf=await ctx.decodeAudioData(await blob.arrayBuffer())
  const raw=buf.getChannelData(0),pcm=new Int16Array(raw.length)
  for(let i=0;i<raw.length;i++)pcm[i]=Math.round(Math.max(-1,Math.min(1,raw[i]))*32767)
  return wave(new Uint8Array(pcm.buffer),16000)
}
export function MicButton({s,append,configure,notify,trigger}){
  const [state,S]=useState(''),ref=useRef(),add=useRef();add.current=append
  const provider=voiceOptions(s.voice).asr
  function stop(){
    const t=ref.current
    if(!t)return
    ref.current=null;t.stream?.getTracks().forEach(x=>x.stop())
    clearTimeout(t.timeout);S('')
    if(active===t.cancel){active=null;rpc('cancel').catch(()=>{})}
  }
  useEffect(()=>{
    const off=window.desktop.listen(e=>{if(e.type==='quiet')stop()})
    return ()=>{off();stop()}
  },[provider,s.scope?.chat,s.scope?.project,s.scope?.model])
  async function record(){
    if(!provider){configure();return}
    if(ref.current){
      if(ref.current.rec?.state==='recording')ref.current.rec.stop()
      return
    }
    own(stop)
    const t=ref.current={cancel:stop}
    const valid=()=>ref.current===t
    S('wait')
    try{
      await rpc('start',{provider})
      if(!valid())return
      t.stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false})
      if(!valid()){t.stream.getTracks().forEach(x=>x.stop());return}
      const rec=t.rec=new MediaRecorder(t.stream)
      const pieces=[]
      rec.ondataavailable=e=>pieces.push(e.data)
      rec.onerror=()=>{if(valid()){notify('无法录音，请检查麦克风。');stop()}}
      rec.onstop=async()=>{
        clearTimeout(t.timeout);t.stream.getTracks().forEach(x=>x.stop())
        if(!valid())return
        S('wait')
        try{
          const data=await encode(new Blob(pieces,{type:rec.mimeType}))
          if(!valid())return
          const text=await rpc('asr',{provider,data})
          if(valid())add.current(text)
        }catch(e){if(valid())notify(e.message||'无法识别这段录音。')}
        finally{if(valid())stop()}
      }
      rec.start();S('on')
      t.timeout=setTimeout(()=>{if(rec.state==='recording')rec.stop()},120000)
    }catch(e){
      if(valid()){notify(/[\u4e00-\u9fff]/.test(e.message)?e.message:'无法访问麦克风，请在 Windows 中启用录音权限。');stop()}
    }
  }
  useEffect(()=>{if(trigger)record()},[trigger])
  if(state)return <div className="recording"><IconBtn className={state==='on'?'danger':'spin'} icon={state==='on'?Square:LoaderCircle}
    label={state==='on'?'结束并转写':'处理中'} onClick={record}/><IconBtn size={14} icon={X} label="取消录音" onClick={stop}/></div>
  return <button className="iconBtn" aria-label="语音输入" title={provider?'录音并转写 · '+providers[provider].brand:'选择语音输入服务商'} onClick={record}><I icon={Mic}/></button>
}
export function Speak({text,s,notify}){
  const [on,S]=useState(false),ref=useRef()
  const provider=voiceOptions(s.voice).tts
  function stop(){
    const t=ref.current
    if(!t)return
    ref.current=null;t.ctx?.close();t.end?.();S(false)
    if(active===t.cancel){active=null;speechSynthesis.cancel();rpc('cancel').catch(()=>{})}
  }
  useEffect(()=>{
    speechSynthesis.getVoices()
    const off=window.desktop.listen(e=>{if(e.type==='quiet')stop()})
    return ()=>{off();stop()}
  },[provider])
  async function play(){
    if(on){stop();return}
    own(stop);S(true)
    const t=ref.current={cancel:stop}
    try{
      for(const part of readable(text).match(/[\s\S]{1,900}/gu)||[]){
        if(t!==ref.current)break
        if(provider==='system'){
          const voices=speechSynthesis.getVoices().filter(v=>v.localService)
          const voice=voices.find(v=>v.lang?.startsWith((s.language||'zh').slice(0,2)))||voices[0]
          if(!voice)throw Error('没有检测到本机音色，可在设置中选择云端朗读。')
          await new Promise((resolve,reject)=>{
            const u=new SpeechSynthesisUtterance(part)
            u.voice=voice;u.onend=resolve;u.onerror=()=>reject(Error('朗读未完成。'));t.end=resolve
            speechSynthesis.speak(u)
          })
        }else{
          t.ctx??=new AudioContext()
          const bytes=await rpc('speak',{provider,text:part})
          if(t!==ref.current)break
          const b=await t.ctx.decodeAudioData(bytes.buffer)
          if(t!==ref.current)break
          const src=t.ctx.createBufferSource();src.buffer=b;src.connect(t.ctx.destination)
          await new Promise(resolve=>{src.onended=resolve;t.end=resolve;src.start()})
        }
      }
    }catch(e){if(ref.current===t)notify(e.message)}
    finally{if(ref.current===t)stop()}
  }
  return <button className={'iconBtn '+(on?'warm':'')} aria-label={on?'停止朗读':'朗读回复'} title={on?'停止朗读':'AI 朗读 · '+(providers[provider]?.brand||'本机语音')} onClick={play}><I size={15} icon={on?Square:Volume2}/></button>
}
