import {useEffect,useRef,useState} from 'react'
import {Mic,AudioLines,Square,LoaderCircle,X,Volume2} from 'lucide-react'
import {I,call,IconBtn} from './widgets.jsx'
import {voices,dynamicVoices,wave,voiceOptions,readable} from './audio.mjs'
import {providers} from './providers.mjs'
const rpc=(kind,a={})=>call('audio',{kind,...a})
import {streamMic,joinDictation} from './live-mic.mjs'
import {VoiceFocus,watchTracks,stopTracks} from './voice-focus.mjs'
const focus=new VoiceFocus()
focus.watch(window.desktop,document,window)
export const quietVoice=()=>focus.quiet()
export function roomDictation(roomKey,options){
  return streamMic({...options,screen:false,focus,request:(op,args)=>call(op,{...args,roomKey})})
}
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
      {s.os==='Windows'&&<p className="fine">本机连续听写 · 点击输入框的麦克风即可使用。边说边出字，停顿后逐段追加到草稿。切出窗口停止，语音不会自动发送。配置云端后，可单独点声波按钮使用本机听写。</p>}
      <div className="lineChoice"><span>云端转写</span><select aria-label="语音输入服务商" value={v.asr} onChange={e=>change({asr:e.target.value})}>
        <option value="">未启用</option>{vendors}</select></div>
      <p className="fine">单次录音最多 2 分钟。结束后交给所选平台转写，只填入草稿。录音中取消或锁屏会丢弃本段，已送出的请求无法收回。</p>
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
export async function encode(blob){
  const ctx=new OfflineAudioContext(1,1,16000)
  const buf=await ctx.decodeAudioData(await blob.arrayBuffer())
  const raw=buf.getChannelData(0),pcm=new Int16Array(raw.length)
  try{
    for(let i=0;i<raw.length;i++)pcm[i]=Math.round(Math.max(-1,Math.min(1,raw[i]))*32767)
    return wave(new Uint8Array(pcm.buffer),16000)
  }finally{pcm.fill(0);raw.fill(0)}
}
export function DictationStatus({live}){
  if(!live)return null
  const {draft,phase,missed,review}=live
  return <div className="liveCaption" data-phase={phase}>
    <span role="status">{phase==='opening'?'准备本机听写…':phase==='ending'?'正在整理末句…':'听写中'}</span>
    <span className={draft?'raw':''} dir="auto">{draft||(missed?'有一句没听清，请核对草稿。':review?'部分文字请核对。':phase==='listening'?'继续说，停顿时自动分段。点停止后可发送。':'录音只在本机处理。')}</span>
  </div>
}
export function DraftMic({s,edit,draft,configure,notify,localScreen=false,live,update,blocked}){
  const ref=useRef(),text=useRef(draft)
  text.current=draft
  const cloud=!localScreen&&voiceOptions(s.voice).asr
  const mine=live?.token&&live.token===ref.current?.token
  useEffect(()=>()=>ref.current?.cancel(),[s.chat,s.project,s.provider,s.language,cloud])
  useEffect(()=>{if(blocked)ref.current?.cancel()},[blocked])
  if(s.os!=='Windows')return <MicButton s={s} append={value=>edit(d=>d+value)} configure={configure} notify={notify}/>
  function start(){
    if(ref.current||blocked)return
    const active=streamMic({request:call,screen:localScreen,focus,
      report:value=>{if(ref.current===active)update(value)},
      commit:segments=>{
        if(ref.current!==active)return
        text.current=joinDictation(text.current,segments)
        edit(before=>{
          try{return joinDictation(before,segments)}catch{return before}
        })
      },
      finished:warning=>{
        if(ref.current!==active)return
        ref.current=null
        update(old=>old?.token===active.token?null:old)
        if(warning)notify(warning)
      }})
    ref.current=active
    active.start()
  }
  if(mine)return <div className="recording">
    {live.phase==='listening'&&<IconBtn className="danger" icon={Square} label="结束听写，保留末句" onClick={()=>ref.current?.finish()}/>}
    <IconBtn icon={X} label="关闭麦克风，丢弃未定稿的末句" onClick={()=>ref.current?.cancel()}/>
  </div>
  return <>
    <button type="button" className="iconBtn liveMic" disabled={!!live||!!blocked} aria-label={localScreen?'跨屏连续听写':'连续听写'}
      title="连续听写 · 本机识别，停顿分段，点击停止后再发送" onClick={start}><I icon={cloud?AudioLines:Mic}/>{!localScreen&&!cloud&&<span>听写</span>}</button>
    {cloud&&!live&&<MicButton s={s} append={value=>edit(d=>d+value)} configure={configure} notify={notify}/>}
  </>
}
export function MicButton({s,append,configure,notify,trigger,localScreen=false}){
  const [state,S]=useState(''),ref=useRef(),add=useRef();add.current=append
  const provider=localScreen?'local-screen':voiceOptions(s.voice).asr
  const request=localScreen?(kind,data)=>call('screenMic',{kind,...data}):rpc
  function stop(){
    const t=ref.current
    if(!t)return
    ref.current=null
    clearTimeout(t.timeout)
    t.unwatch?.()
    if(t.rec)t.rec.ondataavailable=t.rec.onstop=t.rec.onerror=null
    t.pieces.length=0
    stopTracks(t.stream)
    t.release()
    rpc('cancel',{token:t.token}).catch(()=>{})
    S('')
  }
  useEffect(()=>stop,[provider,s.scope?.chat,s.scope?.project,s.scope?.model,s.chat,s.project,s.model])
  async function record(){
    if(!provider){configure();return}
    if(document.hidden)return
    if(ref.current){
      ref.current.finish?.()
      return
    }
    const t=ref.current={token:crypto.randomUUID(),release:focus.enter(stop),pieces:[]}
    const valid=()=>ref.current===t&&!document.hidden
    S('wait')
    try{
      await request('start',{provider,token:t.token})
      if(!valid())return
      t.stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false})
      if(!valid()){stopTracks(t.stream);return}
      const lost=()=>{if(ref.current===t){stop();notify('无法录音，请检查麦克风。')}}
      t.unwatch=watchTracks(t.stream,lost)
      if(!valid())return
      const rec=t.rec=new MediaRecorder(t.stream)
      rec.ondataavailable=e=>{if(valid())t.pieces.push(e.data)}
      rec.onerror=lost
      rec.onstop=async()=>{
        clearTimeout(t.timeout)
        t.unwatch()
        stopTracks(t.stream)
        if(!valid()||!t.requested)return lost()
        S('wait')
        try{
          const data=await encode(new Blob(t.pieces,{type:rec.mimeType}))
          t.pieces.length=0
          try{
            if(!valid())return
            const text=await request('asr',{provider,data,token:t.token})
            if(valid())add.current(text)
          }finally{data.fill(0)}
        }catch(e){if(valid())notify(e.message||'无法识别这段录音。')}
        finally{if(ref.current===t)stop()}
      }
      t.finish=()=>{
        if(!valid()||rec.state!=='recording')return
        t.requested=true
        rec.stop()
      }
      rec.start();S('on')
      t.timeout=setTimeout(t.finish,localScreen?14000:120000)
    }catch(e){
      if(valid()){notify(/[\u4e00-\u9fff]/.test(e.message)?e.message:'无法访问麦克风，请在 Windows 中启用录音权限。');stop()}
    }
  }
  useEffect(()=>{if(trigger)record()},[trigger])
  if(state)return <div className="recording"><IconBtn className={state==='on'?'danger':'spin'} icon={state==='on'?Square:LoaderCircle}
    label={state==='on'?'结束并转写':'处理中'} onClick={record}/><IconBtn size={14} icon={X} label={localScreen?'关闭麦克风并丢弃录音':'取消录音'} onClick={stop}/></div>
  return <button className="iconBtn" aria-label={localScreen?'本机语音输入':'语音输入'} title={localScreen?'本机听写至草稿 · 最长 14 秒 · 可随时关麦':provider?'录音并转写 · '+providers[provider].brand:'选择语音输入服务商'} onClick={record}><I icon={Mic}/></button>
}
export function Speak({text,s,notify}){
  const [on,S]=useState(false),ref=useRef()
  const provider=voiceOptions(s.voice).tts
  function stop(){
    const t=ref.current
    if(!t)return
    ref.current=null;t.ctx?.close();t.end?.();S(false)
    if(t.release())speechSynthesis.cancel()
    rpc('cancel',{token:t.token}).catch(()=>{})
  }
  useEffect(()=>stop,[provider,s.voice?.voice,s.scope?.chat,s.scope?.project,s.chat,s.project])
  async function play(){
    if(on){stop();return}
    if(document.hidden)return
    S(true)
    const t=ref.current={token:crypto.randomUUID(),release:focus.enter(stop)}
    try{
      for(const part of readable(text).match(/[\s\S]{1,900}/gu)||[]){
        if(t!==ref.current)break
        if(provider==='system'){
          let voices=speechSynthesis.getVoices().filter(v=>v.localService)
          if(!voices.length){
            await new Promise(resolve=>{
              const ready=()=>{clearTimeout(timer);speechSynthesis.removeEventListener('voiceschanged',ready);resolve()}
              const timer=setTimeout(ready,1200)
              t.end=ready
              speechSynthesis.addEventListener('voiceschanged',ready)
            })
            if(t!==ref.current)break
            voices=speechSynthesis.getVoices().filter(v=>v.localService)
          }
          const voice=voices.find(v=>v.lang?.startsWith((s.language||'zh').slice(0,2)))||voices[0]
          if(!voice)throw Error('没有检测到本机音色，可在设置中选择云端朗读。')
          await new Promise((resolve,reject)=>{
            const u=new SpeechSynthesisUtterance(part)
            u.voice=voice;u.onend=resolve;u.onerror=()=>reject(Error('朗读未完成。'));t.end=resolve
            speechSynthesis.speak(u)
          })
        }else{
          t.ctx??=new AudioContext()
          const bytes=await rpc('speak',{provider,text:part,token:t.token})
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
