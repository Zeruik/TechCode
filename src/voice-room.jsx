import {useEffect,useRef,useState} from 'react'
import {AudioLines,PhoneOff,Mic,MicOff,Send,Volume2,CircleStop,Check,Trash2} from 'lucide-react'
import {Dialog,call} from './widgets.jsx'
import {tr} from './i18n.mjs'
import {encode,quietVoice} from './voice-ui.jsx'
import {holdAudio,readAloud} from './voice-local.mjs'
import {roomSounds,captionAction,roomSummary,roomLimit,guestLabel} from './room-evidence.mjs'
import './voice-room.css'

const sounds={tap:'短促敲击',key:'高频短响',tone:'稳定音调',low:'低频响动',rustle:'摩擦声',burst:'气流声',other:'其他声响'}
const time=us=>(us/1e6).toFixed(2)+' s'

export function VoiceRoom({s,locked,close,add}){
  const [room,setRoom]=useState(null),[status,setStatus]=useState('opening')
  const [note,tell]=useState(''),[lines,show]=useState([]),[input,change]=useState('')
  const [review,reviewing]=useState(false),[uncertain,warn]=useState(false)
  const [muted,mute]=useState(false),[spoken,auto]=useState(false)
  const [guest,invite]=useState(false),[acknowledged,ack]=useState(false)
  const [track,markers]=useState(null)
  const provisional=useRef(false)
  const [discard,discarding]=useState(false)
  const [confirm,askStop]=useState(null),[summary,revise]=useState(null)
  const seq=useRef(0),active=useRef(null),session=useRef(null),box=useRef(null),feed=useRef(null)
  const rpc=(kind,fields={},key=session.current?.key)=>call('voiceRoom',{kind,key,...fields})
  function clearCaption(){
    if(provisional.current)change('')
    provisional.current=false
    invite(false);ack(false);reviewing(false);warn(false);markers(null)
  }
  function endTurn(){
    const turn=active.current
    if(!turn)return
    active.current=null
    turn.controller.abort()
    if(turn.remote)rpc('interrupt',{serial:turn.serial}).catch(()=>{})
    setStatus('')
  }
  function begin(stage,remote=true){
    endTurn()
    const turn={serial:++seq.current,controller:new AbortController(),remote}
    active.current=turn
    setStatus(stage);tell('')
    return turn
  }
  function finish(turn,error) {
    if(active.current!==turn)return
    if(error)tell(tr(error.message||'本机听写不可用，请改用文字。'))
    if(error&&turn.remote)rpc('interrupt',{serial:turn.serial}).catch(()=>{})
    active.current=null
    setStatus('')
  }
  function end(){
    endTurn()
    if(session.current)rpc('end').catch(()=>{})
    session.current=null
  }
  useEffect(()=>{
    quietVoice()
    let left=false
    const quiet=()=>{
      if(left)return
      left=true
      end();clearCaption()
      setRoom(null);setStatus('');askStop(null);mute(true);auto(false)
      tell(tr('通话已结束，录音不会自动恢复。'))
    }
    const off=window.desktop.listen(e=>{if(e.type==='quiet')quiet()})
    const visible=()=>{if(document.hidden)quiet()}
    const blur=()=>{invite(false);if(active.current?.capture)endTurn()}
    document.addEventListener('visibilitychange',visible)
    window.addEventListener('blur',blur)
    window.addEventListener('pagehide',quiet)
    window.speechSynthesis?.getVoices()
    rpc('open',{chat:s.chat,project:s.project}).then(value=>{
      if(left){rpc('end',{},value.key).catch(()=>{});return}
      session.current=value
      setRoom(value);setStatus('')
    }).catch(e=>{if(!left){tell(e.message);setStatus('')}})
    return ()=>{
      left=true;off();end()
      document.removeEventListener('visibilitychange',visible)
      window.removeEventListener('blur',blur)
      window.removeEventListener('pagehide',quiet)
    }
  },[])
  useEffect(()=>{if(feed.current)feed.current.scrollTop=feed.current.scrollHeight},[lines])
  function hang(){
    end();askStop(null);markers(null);invite(false)
    if(summary!==null){if(!summary.trim())close();else discarding(true);return}
    if(!lines.length&&!input.trim()){close();return}
    // Only deliberately selected, confirmed user lines enter the summary.
    // Provisional captions and assistant claims are never source material.
    revise(roomSummary(lines,tr(guestLabel)))
  }
  useEffect(()=>{
    const key=e=>{
      if(e.key!=='Escape'||e.isComposing)return
      e.preventDefault()
      if(confirm)return askStop(null)
      if(status==='speaking'||active.current?.capture)return endTurn()
      if(discard)discarding(false)
      else hang()
    }
    window.addEventListener('keydown',key,true)
    return ()=>window.removeEventListener('keydown',key,true)
  })
  async function press(){
    if(!room||muted||input||active.current?.capture||document.hidden||confirm||!idle)return
    const turn=begin('starting')
    turn.capture=true
    turn.guest=guest
    clearCaption()
    try{
      await rpc('record',{serial:turn.serial})
      if(turn!==active.current)return
      const blob=await holdAudio(turn,()=>setStatus('recording'))
      if(turn!==active.current)return
      setStatus('decoding')
      const wav=await encode(blob)
      try{
        if(turn!==active.current)return
        try{markers(roomSounds(wav))}catch{markers(null)}
        const result=await rpc('caption',{serial:turn.serial,wav})
        if(turn!==active.current)return
        provisional.current=true
        change(result.text);reviewing(turn.guest?'guest':'self');warn(result.uncertain)
        finish(turn)
        box.current?.focus()
      }finally{wav.fill(0)}
    }catch(e){finish(turn,e)}
  }
  function lift(){
    const t=active.current
    if(!t?.capture || t.released)return
    if(t.release)t.release()
    else {endTurn();tell(tr('松开过早，请在出现录音提示后说话。'))}
  }
  async function read(text){
    const turn=begin('speaking',false)
    try{await readAloud(text,s.language,turn);finish(turn)}
    catch(e){finish(turn,e)}
  }
  async function ask(local){
    const question=input.trim()
    if(!room||!question||confirm||status&&status!=='speaking'||document.hidden)return
    if(!captionAction(review,acknowledged,local?'ask':'note'))return
    if(lines.length>=40)return tell(tr('本次要点已满，请先挂断并整理。'))
    if(!local){
      endTurn()
      show(rows=>[...rows,{question,include:true,guest:review==='guest'}])
      change('');clearCaption();tell('')
      return
    }
    const turn=begin('answering')
    try{
      const answer=await rpc('ask',{text:question,serial:turn.serial})
      if(active.current!==turn)return
      change('');clearCaption()
      show(rows=>[...rows,{question,answer,include:false}])
      finish(turn)
      if(spoken)read(answer)
    }catch(error){finish(turn,error)}
  }
  const task=s.current?.turns.at(-1)
  function stopTask(){
    if(!confirm){endTurn();askStop(task?.id);return}
    askStop(null)
    rpc('stopTask',{confirmed:true,turn:confirm}).then(()=>tell(tr('已请求停止任务。'))).catch(e=>tell(e.message))
  }
  const idle=!status||status==='speaking'
  const disabled=!room||!!confirm
  const canHold=!disabled&&!muted&&!input&&(idle||!!active.current?.capture)
  function edit(v){change(v);if(!v)clearCaption();else if(review)ack(false);else invite(false)}
  return <Dialog title={summary===null?'语音对话':'通话摘要'} styleName="voiceRoom" close={hang}>
    <div className="roomIdentity"><span className="truncate">{s.current.title}</span>
      <small className="truncate">{room?.model||'仅记要点'}</small></div>
    {summary!==null?<div className="roomEnd">
      <p>仅包含你勾选的原话。保存会追加到本对话草稿，并设为本轮不计入记忆。已共享的草稿可在手机查看。</p>
      <textarea autoFocus aria-label="通话摘要" placeholder="决定、待办或未解决的问题" value={summary} maxLength={roomLimit} onChange={e=>revise(e.target.value)}/>
      {!!input&&<p>未提交的字幕或输入未加入摘要。</p>}
        {summary.length>roomLimit&&<p role="alert">{tr('摘要过长，请缩短后保存。')} {summary.length} / {roomLimit}</p>}
      <div className="roomBar">
        {discard?<><strong>丢弃通话摘要？</strong><button onClick={()=>discarding(false)}>取消</button><button className="roomStop" onClick={close}>确认丢弃</button></>:<button onClick={hang}><Trash2 size={15}/>丢弃</button>}
        <button className="roomPost" disabled={discard||!summary.trim()||summary.length>roomLimit} onClick={()=>{if(add(summary.trim()))close()}}><Check size={15}/>存入本对话草稿</button>
      </div>
    </div>:<>
      <div className="roomFeed" aria-live="polite" ref={feed}>
        {!lines.length&&<div className="roomIntro">
          <AudioLines size={34}/>
          <strong>只讨论，不执行操作</strong>
          <p>按住说话，松开后在本机转写。请单人近讲，先核对字幕。不会自动发送，也不保存原始录音。</p>
          <p>{room?.model?'只有确认的文字会交给本机模型。通话只参考最近三轮。':'可先记要点。问答需要选择本机 Ollama 模型。'}</p>
        </div>}
        {lines.map(({question,answer,include,guest},index)=><article key={index}>
          <label><input type="checkbox" checked={include} onChange={()=>show(rows=>rows.map((v,i)=>i===index?{...v,include:!v.include}:v))}/>
            <span>{guest&&<b>{tr(guestLabel)} · </b>}{question}</span><small>加入摘要</small></label>
          {answer&&<div>{answer}</div>}
        </article>)}
      </div>
      {!!track?.marks.length&&<details className="roomTrace">
          <summary>{tr('本段声迹')} · {track.marks.length}{track.more?'+':''}</summary>
          <small>仅本机估计声响，不辨认说话人。不会写入摘要。</small>
          {track.marks.map(m=><div key={m.atUs}><time>{time(m.atUs)} – {time(m.untilUs)}</time> · {tr(sounds[m.shape])}</div>)}
        </details>}
      <div className="roomInput">
        <div role="status" data-on={status==='recording'}>
          {note||({opening:tr('正在准备'),starting:tr('正在打开麦克风'),recording:tr('录音中，松开转写'),decoding:tr('正在本机转写'),answering:tr('等待本机回复'),speaking:tr('正在朗读')})[status]||
           (review?uncertain?'识别不确定，请先核对文字。':'请核对字幕。':muted?'已静音':'按住说或输入文字')}</div>
        <textarea ref={box} aria-label="核对字幕或输入文字" maxLength={600} rows={2} value={input}
          disabled={!idle||disabled} placeholder="核对字幕或输入文字" onChange={e=>edit(e.target.value)}/>
        {review&&!confirm?<div className="roomBar roomConsent">
          <label><input type="checkbox" checked={acknowledged} onChange={e=>ack(e.target.checked)}/>
            {review==='guest'?'对方同意，仅留匿名要点':'已核对，只有我说的话'}</label>
          <button onClick={clearCaption}>丢弃本段</button>
        </div>:null}
        {confirm?<div className="roomBar">
          <strong>停止当前任务和子任务？</strong>
          <button onClick={()=>askStop(null)}>取消</button>
          <button className="roomStop" disabled={!locked||task?.id!==confirm} onClick={stopTask}>确认停止任务</button>
        </div>:<>
        <div className="roomBar">
          {s.os==='Windows'&&<>
            <button aria-pressed={muted} disabled={!room} onClick={()=>{if(!muted){if(active.current?.capture)endTurn();clearCaption()}mute(!muted)}}>
              {muted?<MicOff size={16}/>:<Mic size={16}/>}{muted?'解除静音':'静音'}</button>
            <button disabled={!canHold} className="roomPress" aria-pressed={status==='recording'}
              onContextMenu={e=>e.preventDefault()}
              onPointerDown={e=>{if(!e.isPrimary||e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);press()}}
              onPointerUp={e=>{if(e.isPrimary)lift()}} onPointerCancel={endTurn} onLostPointerCapture={lift}
              onKeyDown={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();if(!e.repeat)press()}}}
              onKeyUp={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();lift()}}}
              onClick={e=>{if(e.detail===0){if(active.current?.capture)lift();else press()}}}>
              <AudioLines size={16}/>按住说</button>
          </>}
          <button disabled={disabled||!idle||!input.trim()||!captionAction(review,acknowledged,'note')} onClick={()=>ask(false)}>记为要点</button>
          {room?.model&&review!=='guest'&&<button className="roomPost" disabled={!idle||!input.trim()||!captionAction(review,acknowledged,'ask')} onClick={()=>ask(true)}><Send size={15}/>确认提问</button>}
        </div>
        <div className="roomBar">
          {s.os==='Windows'&&canHold&&idle&&<label><input type="checkbox" checked={guest} onChange={e=>invite(e.target.checked)}/>对方已同意，下段记他人发言</label>}
          {room?.model&&<label><input type="checkbox" checked={spoken} onChange={()=>{if(spoken&&status==='speaking')endTurn();auto(!spoken)}}/>本机朗读</label>}
          {status==='speaking'&&<button onClick={endTurn}><Volume2 size={15}/>停止朗读</button>}
          {['answering','decoding','starting'].includes(status)&&<button onClick={endTurn}>取消</button>}
          {locked&&room&&<button onClick={stopTask}><CircleStop size={15}/>停止任务</button>}
          <button className="roomStop" onClick={hang}><PhoneOff size={15}/>挂断</button>
        </div>
        </>}
      </div>
    </>}
  </Dialog>
}
