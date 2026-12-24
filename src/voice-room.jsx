import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowDown,AudioLines,PhoneOff,Mic,MicOff,Send,Volume2,CircleStop,Check,Trash2} from 'lucide-react'
import {Dialog,call} from './widgets.jsx'
import {tr} from './i18n.mjs'
import {encode,quietVoice,roomDictation} from './voice-ui.jsx'
import {joinDictation,voiceNoteLimit,voiceQuestionLimit,readingDiff} from './live-captions.mjs'
import {CaptionKit} from './voice-kit.jsx'
import {LiveConversation} from './voice-conversation.mjs'
import {holdAudio,readAloud} from './voice-local.mjs'
import {playAnswer} from './voice-playback.mjs'
import {supportsCorrection} from './voice-duplex.mjs'
import {listenDuringReply} from './voice-listen.mjs'
import {roomSounds,captionAction,roomSummary,roomLimit,guestLabel} from './room-evidence.mjs'
import {AppSound} from './app-sound.jsx'
import './voice-room.css'

const sounds={tap:'短促敲击',key:'高频短响',tone:'稳定音调',low:'低频响动',rustle:'摩擦声',burst:'气流声',other:'其他声响'}
const time=us=>(us/1e6).toFixed(2)+' s'

function Reading({text,other}){
  const [start,difference,end]=readingDiff(text,other)
  return <span>{start}{difference&&<mark>{difference}</mark>}{end}</span>
}

// Keep the two reading positions independent. Text arriving from either
// stream must not pull a reader away from an earlier line.
function useReadingPosition(empty){
  const ref=useRef(null),locked=useRef(false)
  const [away,setAway]=useState(false)
  const pin=value=>{
    if(locked.current===value)return
    locked.current=value
    setAway(value)
  }
  const latest=()=>{
    pin(false)
    if(ref.current)ref.current.scrollTop=ref.current.scrollHeight
  }
  useLayoutEffect(()=>{
    if(empty||!locked.current)latest()
  })
  const onScroll=({currentTarget:el})=>{
    pin(el.scrollHeight-el.clientHeight-el.scrollTop>12)
  }
  return {ref,onScroll,away,latest}
}

function LivePanel({state,session,hang}){
  const caption=useReadingPosition(!state.text&&!state.draft)
  const muted=state.mic==='muted'
  const active=state.mic==='listening'
  const output=state.stage==='speaking'
  const phase=state.verifying?(output?'正在本机核对插话':'正在本机核对字幕'):output?(state.held?'已暂停朗读，正在听':'正在朗读'):state.stage?'等待本机回复':''
  return <section className="roomLive">
    <div role="status" data-on={active}>
      <AudioLines size={18}/>
      <strong>{muted?'已静音':active?'正在听':'正在打开麦克风'}</strong>
      {phase&&<span>{tr(phase)}</span>}
      {caption.away&&<button className="roomFollow" onClick={caption.latest}><ArrowDown size={14}/>最新字幕</button>}
    </div>
    <div className="roomWords" ref={caption.ref} onScroll={caption.onScroll} tabIndex={0} aria-label="实时字幕">
      {state.text}
      {!!state.draft&&<em>{state.text?' ':''}{state.draft}</em>}
      {!state.text&&!state.draft&&<small>{muted?'麦克风已关闭。':'说话时这里会显示实时字幕。'}</small>}
    </div>
    {!!state.warning&&<small className="roomWarning">{tr(state.warning)}</small>}
    <div className="roomBar">
      <button aria-pressed={muted} onClick={()=>muted?session.start():session.mute()}>
        {muted?<MicOff size={16}/>:<Mic size={16}/>}{muted?'解除静音':'静音'}</button>
      {state.stage&&<button onClick={()=>session.stopReply()}><CircleStop size={16}/>{output?'停止朗读':'停止回答'}</button>}
      <button onClick={()=>session.close()}>切回手动</button>
      <button className="roomStop" onClick={hang}><PhoneOff size={15}/>挂断</button>
    </div>
  </section>
}

export function VoiceRoom({s,locked,close,add}){
  const [continuous,display]=useState(null),conversation=useRef(null)
  const [room,setRoom]=useState(null),[status,setStatus]=useState('opening')
  const [note,tell]=useState(''),[lines,show]=useState([]),[input,change]=useState('')
  const [review,reviewing]=useState(false),[uncertain,warn]=useState(false)
  const [muted,mute]=useState(false),[spoken,auto]=useState(false)
  const [repeat,setRepeat]=useState(false),[live,stream]=useState(null)
  function allowOver(value){
    setOver(value)
    if(!value)setRepeat(false)
  }
  const [over,setOver]=useState(false),[listening,hear]=useState(null)
  const [guest,invite]=useState(false),[acknowledged,ack]=useState(false)
  const [track,markers]=useState(null),[ambient,setAmbient]=useState(false)
  const ambientRef=useRef(false),audioGeneration=useRef(0)
  function environment(on){
    ambientRef.current=on
    setAmbient(on)
    if(!on){
      markers(null)
      if(active.current?.ambientOnly)endTurn()
      else if(active.current)active.current.events=false
    }
  }
  const provisional=useRef(false)
  const [discard,discarding]=useState(false)
  const [confirm,askStop]=useState(null),[summary,revise]=useState(null)
  const seq=useRef(0),active=useRef(null),session=useRef(null),box=useRef(null)
  const feed=useReadingPosition(!lines.length)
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
    clearTimeout(turn.sampleTimer)
    turn.controller.abort()
    if(turn.mic)stream(null)
    hear(null)
    if(turn.playback)rpc('silence',{serial:turn.playback}).catch(()=>{})
    if(turn.remote)rpc('interrupt',{serial:turn.serial}).catch(()=>{})
    setStatus('')
  }
  function closeInput(){
    allowOver(false)
    const turn=active.current
    if(!turn)return
    if(turn.capture)return endTurn()
    turn.noMic=true
    if(turn.stopInput)turn.stopInput()
    else if(turn.over&&turn.playback)endTurn()
  }
  function stopOutput(){
    if(active.current?.stopOutput)active.current.stopOutput()
    else endTurn()
  }
  function narration(enabled){
    audioGeneration.current++
    if(!enabled){
      allowOver(false)
      if(active.current?.over)closeInput()
      if(active.current?.playback)stopOutput()
    }
    auto(enabled)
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
    hear(null)
    clearTimeout(turn.sampleTimer)
    if(error&&turn.over)allowOver(false)
    if(error)tell(tr(error.message||'本机听写不可用，请改用文字。'))
    if(error&&turn.remote)rpc('interrupt',{serial:turn.serial}).catch(()=>{})
    active.current=null
    setStatus('')
  }
  function reviewQuestion(value){
    if(input||status||!room||confirm)return
    conversation.current?.close()
    clearCaption()
    change(value);reviewing('self');warn(true);ack(false);tell('')
    requestAnimationFrame(()=>box.current?.focus())
  }
  function startConversation(){
    if(!room?.model||conversation.current||muted||guest||input||status||active.current||document.hidden||confirm)return
    clearCaption();allowOver(false);environment(false);tell('')
    const key=room.key
    const instance=new LiveConversation({
      mic:opts=>roomDictation(key,opts),
      rpc:(kind,params)=>rpc(kind,params,key),
      next:()=>++seq.current,
      emit:display,
      line:row=>show(rows=>{
        if(row.corrects)return rows.map(item=>item.option===row.corrects?
          {...row,review:false,include:false}:item)
        if(!row.serial||row.question)return [...rows,{...row,include:false}]
        return rows.map(item=>item.serial===row.serial?{...item,...row}:item)
      }),
      finish:message=>{
        if(conversation.current!==instance)return
        conversation.current=null
        display(null)
        if(message)tell(tr(message))
      }
    })
    conversation.current=instance
    instance.start()
  }
  function end(){
    conversation.current?.close()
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
      end();allowOver(false);clearCaption();environment(false)
      setRoom(null);setStatus('');askStop(null);mute(true);auto(false)
      tell(tr('通话已结束，录音不会自动恢复。'))
    }
    const off=window.desktop.listen(e=>{
      if(e.type==='quiet')quiet()
      if(e.type==='voiceBlur'&&session.current?.key===e.key&&conversation.current?.id===e.conversation)
        conversation.current?.close('通话已结束，录音不会自动恢复。')
    })
    const visible=()=>{if(document.hidden)quiet()}
    const blur=()=>{
      conversation.current?.close('通话已结束，录音不会自动恢复。')
      invite(false);closeInput()
    }
    document.addEventListener('visibilitychange',visible)
    const deviceChanged=()=>{
      conversation.current?.close()
      audioGeneration.current++
      allowOver(false)
      auto(false)
      if(active.current?.capture||active.current?.playback)endTurn()
      clearCaption();environment(false);mute(true)
      tell(tr('声音设备已变化，麦克风已关闭。确认设备后再解除静音。'))
    }
    navigator.mediaDevices?.addEventListener('devicechange',deviceChanged)
    window.addEventListener('blur',blur)
    window.addEventListener('pagehide',quiet)
    window.speechSynthesis?.getVoices()
    rpc('open',{chat:s.chat,project:s.project,scratch:!s.current&&!s.chat}).then(value=>{
      if(left){rpc('end',{},value.key).catch(()=>{});return}
      session.current=value
      setRoom(value);setStatus('')
    }).catch(e=>{if(!left){tell(e.message);setStatus('')}})
    return ()=>{
      left=true;off();end()
      document.removeEventListener('visibilitychange',visible)
      navigator.mediaDevices?.removeEventListener('devicechange',deviceChanged)
      window.removeEventListener('blur',blur)
      window.removeEventListener('pagehide',quiet)
    }
  },[])
  function hang(){
    end();askStop(null);markers(null);invite(false)
    if(summary!==null){if(!summary.trim())close();else discarding(true);return}
    if(!lines.length&&!input.trim()&&!continuous?.draft&&!continuous?.text){close();return}
    // Only deliberately selected, confirmed user lines enter the summary.
    // Provisional captions and assistant claims are never source material.
    revise(roomSummary(lines,tr(guestLabel)))
  }
  useEffect(()=>{
    const key=e=>{
      if(e.key!=='Escape'||e.isComposing)return
      e.preventDefault()
      if(conversation.current)return conversation.current.close()
      if(confirm)return askStop(null)
      if(status==='speaking'||active.current?.capture)return endTurn()
      if(discard)discarding(false)
      else hang()
    }
    window.addEventListener('keydown',key,true)
    return ()=>window.removeEventListener('keydown',key,true)
  })
  useEffect(()=>{
    if(live&&box.current)box.current.scrollTop=box.current.scrollHeight
  },[live,input])
  function dictate(){
    if(!room||muted||guest||input||active.current||status||document.hidden||confirm)return
    clearCaption()
    const turn=begin('dictating',false)
    turn.capture=true
    let text=''
    turn.mic=roomDictation(room.key,{
      report:state=>{if(turn===active.current)stream(state)},
      commit:segments=>{
        if(turn!==active.current)return
        const next=joinDictation(text,segments)
        if(next.length>voiceNoteLimit)throw Error('本次要点已满，请先挂断并整理。')
        text=next
        provisional.current=true
        change(text);reviewing('self');ack(false)
        if(segments.some(row=>row.review))warn(true)
      },
      finished:warning=>{
        if(turn!==active.current)return
        stream(null)
        finish(turn)
        if(warning){warn(true);tell(tr(warning))}
        else if(!text)tell(tr('没有听清，请再试一次。'))
        box.current?.focus()
      }
    })
    turn.controller.signal.addEventListener('abort',turn.mic.cancel,{once:true})
    turn.mic.start()
  }
  async function press(ambientOnly=false){
    if(!room||muted||input||active.current?.capture||document.hidden||confirm||!idle)return
    const turn=begin('starting')
    turn.capture=true
    turn.ambientOnly=ambientOnly
    turn.guest=guest
    turn.events=ambientRef.current
    clearCaption()
    try{
      await rpc('record',{serial:turn.serial})
      if(turn!==active.current)return
      const blob=await holdAudio(turn,()=>{
        setStatus(ambientOnly?'listening':'recording')
        if(ambientOnly)turn.sampleTimer=setTimeout(()=>turn.release?.(),3000)
      })
      if(turn!==active.current)return
      setStatus('decoding')
      const wav=await encode(blob)
      try{
        if(turn!==active.current)return
        if(turn.events&&ambientRef.current)try{markers(roomSounds(wav))}catch{markers(null)}
        if(ambientOnly){
          // Spend the microphone grant without ever submitting PCM to ASR.
          rpc('interrupt',{serial:turn.serial}).catch(()=>{})
          finish(turn)
          tell(tr('环境采样已结束。只显示本机声响提示，未转写。'))
          return
        }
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
    if(!t?.capture || t.mic || t.released)return
    if(t.release)t.release()
    else {endTurn();tell(tr('松开过早，请在出现录音提示后说话。'))}
  }
  async function read(text,serial,duplex){
    const turn=begin('speaking',false)
    turn.playback=serial
    turn.over=duplex
    turn.wholeReply=duplex&&repeat
    const key=session.current.key
    try{
      if(duplex){
        const {candidate,error}=await listenDuringReply(turn,text,(kind,params)=>rpc(kind,{serial,...params},key),value=>{
          if(active.current===turn)hear(value)
        })
        if(active.current!==turn)return
        if(candidate&&!turn.noMic){
          provisional.current=true
          change(candidate.text);reviewing('self');ack(false);warn(false)
          tell(tr('朗读已打断。核对字幕后再提问，未自动发送。'))
          box.current?.focus()
        }else if(error)tell(tr(error))
      }else await playAnswer(text,s.language,turn,readAloud,end=>rpc('heard',{serial,end},key))
      finish(turn)
    }catch(e){finish(turn,e)}
    finally{rpc('silence',{serial},key).catch(()=>{})}
  }
  async function ask(local){
    const question=input.trim()
    if(!room||!question||confirm||status&&status!=='speaking'||document.hidden)return
    if(!captionAction(review,acknowledged,local?'ask':'note'))return
    if(!local&&lines.reduce((n,row)=>n+(row.manualNote?row.question.length+1:0),question.length)>roomLimit)return tell(tr('本次要点已满，请先挂断并整理。'))
    if(!local){
      endTurn()
      show(rows=>[...rows,{question,manualNote:true,include:review!=='guest'&&!uncertain,guest:review==='guest'}])
      change('');clearCaption();tell('')
      return
    }
    const turn=begin('answering'),generation=audioGeneration.current
    const duplex=spoken&&over&&supportsCorrection(s.language)&&!muted&&s.os==='Windows'&&!guest
    if(!repeat||!duplex)allowOver(false)
    try{
      const answer=await rpc('ask',{text:question,serial:turn.serial,narrate:spoken,duplex,wholeReply:duplex&&repeat})
      if(active.current!==turn)return
      change('');clearCaption()
      show(rows=>[...rows,{question,answer,include:false}])
      finish(turn)
      if(spoken&&generation===audioGeneration.current&&!(duplex&&turn.noMic))read(answer,turn.serial,duplex)
      else if(spoken)rpc('silence',{serial:turn.serial}).catch(()=>{})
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
  const canHold=!active.current?.mic&&!active.current?.ambientOnly&&!disabled&&!muted&&!input&&(idle||!!active.current?.capture)
  function edit(v){
    if(active.current?.over)closeInput()
    change(v);if(!v)clearCaption();else if(review)ack(false);else invite(false)
  }
  const caption=live?.draft?input+(input?' ':'')+live.draft:input
  const talkState=listening?.decoding?'正在本机核对插话':listening?.listening?
    listening.lowered?'可能在讲话 · 朗读已压低':listening.out?'朗读中 · 正在听插话':'朗读已停 · 麦克风仍在听':null
  return <Dialog title={summary===null?'语音对话':'通话摘要'} styleName="voiceRoom" close={hang}>
    <div className="roomIdentity"><span className="truncate">{s.current?.title||tr('新对话')}</span>
      {feed.away&&summary===null&&<button className="roomFollow" onClick={feed.latest}><ArrowDown size={14}/>最新对话</button>}
      <small className="truncate">{room?.model||'仅记要点'}</small></div>
    {summary!==null?<div className="roomEnd">
      <p>仅包含你勾选的原话。保存会追加到本对话草稿，并设为本轮不计入记忆。已共享的草稿可在手机查看。</p>
      {lines.some(row=>!row.include)&&<details className="roomRecap">
        <summary>从本次通话补充原话</summary>
        <div>{lines.map((row,index)=>{
          if(row.include)return null
          const insert=question=>{
            const fragment=roomSummary([{...row,question,include:true}],tr(guestLabel))
            revise(value=>value?value+'\n'+fragment:fragment)
            show(rows=>rows.map((old,i)=>i===index?{...old,include:true}:old))
          }
          return <article key={index}>
            <button disabled={discard} onClick={()=>insert(row.question)}>
              <span>{row.question}</span><small>{row.review?'核对后加入':'加入摘要'}</small>
            </button>
            {row.alternate&&<button disabled={discard} onClick={()=>insert(row.alternate)}>
              <span>{row.alternate}</span><small>采用另一种听法</small>
            </button>}
          </article>
        })}</div>
      </details>}
      <textarea autoFocus aria-label="通话摘要" placeholder="决定、待办或未解决的问题" value={summary} maxLength={roomLimit} onChange={e=>revise(e.target.value)}/>
      {!!input&&<p>未提交的字幕或输入未加入摘要。</p>}
        {summary.length>roomLimit&&<p role="alert">{tr('摘要过长，请缩短后保存。')} {summary.length} / {roomLimit}</p>}
      <div className="roomBar">
        {discard?<><strong>丢弃通话摘要？</strong><button onClick={()=>discarding(false)}>取消</button><button className="roomStop" onClick={close}>确认丢弃</button></>:<button onClick={hang}><Trash2 size={15}/>丢弃</button>}
        <button className="roomPost" disabled={discard||!summary.trim()||summary.length>roomLimit} onClick={()=>{if(add(summary.trim()))close()}}><Check size={15}/>存入本对话草稿</button>
      </div>
    </div>:<>
      <div className="roomFeed" aria-live="polite" ref={feed.ref} onScroll={feed.onScroll}>
        {!lines.length&&<div className="roomIntro">
          <AudioLines size={34}/>
          <strong>只讨论，不执行操作</strong>
          {continuous?<p>可以一直接着说，也可以随时打断。说「先别说」只停止朗读。</p>:<>
          <p>{s.os==='Windows'?'连续通话可以随时打断。只想记录时选「连续听写」，核对后再发。不会保存原始录音。':'输入文字，核对后提问或记为要点。'}</p>
          {!room?.model&&<p>可先记要点。问答需要选择本机 Ollama 模型。</p>}
          </>}
        </div>}
        {lines.map(({question,answer,include,guest,review:unverified,alternate,option,canPickAlt,stopped,joined,error},index)=>{
          const pick=unverified&&option&&continuous?.option===option&&!input&&!status&&room&&!confirm
          return <article key={index}>
          <label><input type="checkbox" checked={include} onChange={()=>show(rows=>rows.map((v,i)=>i===index?{...v,include:!v.include}:v))}/>
            <span>{guest&&<b>{tr(guestLabel)} · </b>}{question}</span><small>加入摘要</small></label>
          {unverified&&<small>待核对，未提问</small>}
          {pick&&<small className="roomCheckAll">请核对整段。下划线只标出两种听法的差异。</small>}
          {pick&&<section className="roomReadings">
            <button className="roomOriginal" onClick={()=>conversation.current?.choose(option,'original')}>
              <small>确认原句并提问</small><Reading text={question} other={alternate}/></button>
            {canPickAlt&&<button className="roomAlternate" onClick={()=>conversation.current?.choose(option,'alternate')}>
              <small>确认备选并提问</small><Reading text={alternate} other={question}/></button>}
          </section>}
          {unverified&&alternate&&!(pick&&canPickAlt)&&<button className="roomAlternate" disabled={!!input||!!status||!room||!!confirm}
            onClick={()=>reviewQuestion(alternate)}><small>另一种听法，点此核对</small><span>{alternate}</span></button>}
          {(unverified||error)&&!input&&!status&&room&&!confirm&&<button className="roomCorrect"
            onClick={()=>reviewQuestion(question)}>{continuous?'切回手动并修改':'修改后提问'}</button>}
          {answer&&<div>{answer}</div>}
          {stopped&&<small>{error?tr(error):tr(joined?'已合并到下一句':'已打断')}</small>}
        </article>})}
      </div>
      {continuous?.monitoring&&<details className="roomTrace">
        <summary>{tr('环境声提示')} · {continuous.marks?.length||0}</summary>
        <small>仅显示近 30 秒的声响特征，不辨认身份，不加入摘要。</small>
        {continuous.marks?.map(m=><div key={m.atUs}><time>{time(m.atUs)} – {time(m.untilUs)}</time> · {tr(sounds[m.shape])}</div>)}
      </details>}
      {!!track?.marks.length&&<details className="roomTrace">
          <summary>{tr('本段声迹')} · {track.marks.length}{track.more?'+':''}</summary>
          <small>仅本机估计声响，不辨认说话人。不会写入摘要。</small>
          {track.marks.map(m=><div key={m.atUs}><time>{time(m.atUs)} – {time(m.untilUs)}</time> · {tr(sounds[m.shape])}</div>)}
        </details>}
      <div className="roomInput">
        {continuous?<LivePanel state={continuous} session={conversation.current} hang={hang}/>:<>
        {s.os==='Windows'&&room?.model&&supportsCorrection(s.language)&&!input&&!muted&&!guest&&!status&&!confirm&&<div className="roomBar roomCall">
          <div id="roomPolicy">单人近讲，建议戴耳机。说完一句自动交给本机模型回答。切出窗口即停止。</div>
          <button className="roomPost" onClick={startConversation} aria-describedby="roomPolicy"><AudioLines size={17}/>开始连续通话</button>
        </div>}
        <div role="status" data-on={live?.phase==='listening'||status==='recording'||status==='listening'||!!listening?.listening}>
          {live?<>{tr(live.phase==='opening'?'准备本机听写…':live.phase==='ending'?'正在整理末句…':'听写中')} · {caption.length}/{voiceNoteLimit}</>:talkState?tr(talkState):note||({opening:tr('正在准备'),starting:tr('正在打开麦克风'),listening:tr('正在采样环境声 · 不转写'),recording:tr('录音中，松开转写'),decoding:tr('正在本机转写'),answering:tr('等待本机回复'),speaking:tr('正在朗读')})[status]||
           (review?uncertain?'识别不确定，请核对。多人同时说话请丢弃重录。':'请核对字幕。':muted?'已静音':'按住说或输入文字')}</div>
        </>}
        {s.os==='Windows'&&room?.model&&(!s.language||['zh','zh-CN'].includes(s.language))&&
          <CaptionKit rpc={rpc} live={!!continuous} busy={!!status||!!confirm||guest}/>}
        {s.os==='Windows'&&room&&<div className="roomBar roomSources">
          <AppSound rpc={rpc}/>
          {continuous&&<label><input type="checkbox" checked={continuous.deliberate}
            onChange={e=>conversation.current?.waitLonger(e.target.checked)}/>停顿两秒再接话</label>}
          {continuous&&<label title="只在本次开麦期间本机分析，静音即清除。"><input type="checkbox" checked={continuous.monitoring}
            disabled={continuous.mic!=='listening'} onChange={e=>conversation.current?.monitor(e.target.checked)}/>环境声提示</label>}
          {!continuous&&<label title="仅在你启动采样或按住说时分析，不记录原声。"><input type="checkbox" checked={ambient} onChange={e=>environment(e.target.checked)}/>环境声提示</label>}
          {!continuous&&ambient&&<button disabled={!active.current?.ambientOnly&&(!canHold||!!status||guest)} onClick={()=>active.current?.ambientOnly?endTurn():press(true)}>
            {active.current?.ambientOnly?'停止采样':'测 3 秒环境声'}</button>}
        </div>}
        {!continuous&&<>
        <textarea ref={box} aria-label="核对字幕或输入文字" maxLength={voiceNoteLimit} rows={2} value={caption}
          disabled={!idle||disabled} placeholder="核对字幕或输入文字" onChange={e=>edit(e.target.value)}/>
        {input.length>voiceQuestionLimit&&!live&&<small>长段已留在通话中，请分段提问。</small>}
        {review&&!confirm&&!live?<div className="roomBar roomConsent">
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
            <button aria-pressed={muted} disabled={!room} onClick={()=>{if(!muted){closeInput();if(!live)clearCaption()}mute(!muted)}}>
              {muted?<MicOff size={16}/>:<Mic size={16}/>}{muted?'解除静音':'静音'}</button>
            {live?<button className="roomPost" disabled={live.phase==='ending'} onClick={()=>active.current?.mic?.finish()}><CircleStop size={16}/>结束听写</button>:<>
            <button disabled={!canHold} className="roomPress" aria-pressed={status==='recording'}
              onContextMenu={e=>e.preventDefault()}
              onPointerDown={e=>{if(!e.isPrimary||e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);press()}}
              onPointerUp={e=>{if(e.isPrimary)lift()}} onPointerCancel={endTurn} onLostPointerCapture={lift}
              onKeyDown={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();if(!e.repeat)press()}}}
              onKeyUp={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();lift()}}}
              onClick={e=>{if(e.detail===0){if(active.current?.capture)lift();else press()}}}>
              <AudioLines size={16}/>按住说</button>
            {!guest&&<button disabled={!canHold||!!status} className="roomDictate" onClick={dictate}>连续听写</button>}
            </>}
          </>}
          {live?<button onClick={endTurn}>取消末句</button>:<>
          <button disabled={disabled||!idle||!input.trim()||!captionAction(review,acknowledged,'note')} onClick={()=>ask(false)}>记为要点</button>
          {room?.model&&review!=='guest'&&<button className="roomPost" disabled={!idle||!input.trim()||input.length>voiceQuestionLimit||!captionAction(review,acknowledged,'ask')} onClick={()=>ask(true)}><Send size={15}/>确认提问</button>}
          </>}
        </div>
        <div className="roomBar">
          {s.os==='Windows'&&canHold&&idle&&!listening?.listening&&!listening?.decoding&&<label><input type="checkbox" checked={guest} onChange={e=>{allowOver(false);invite(e.target.checked)}}/>对方已同意，下段记他人发言</label>}
          {room?.model&&<label><input type="checkbox" checked={spoken} onChange={e=>narration(e.target.checked)}/>本机朗读</label>}
          {s.os==='Windows'&&supportsCorrection(s.language)&&room?.model&&spoken&&!muted&&!status&&!guest&&<label className="roomOver">
            <input type="checkbox" checked={over} onChange={e=>allowOver(e.target.checked)}/>耳机插话 · 试验
            {!repeat&&<small>下次朗读时最多听 15 秒。说「好的」后还能说「停一下」。本机识别，核对后再发。</small>}
          </label>}
          {over&&!muted&&!status&&<label className="roomOver">
            <input type="checkbox" checked={repeat} onChange={e=>setRepeat(e.target.checked)}/>本次通话每轮朗读时允许插话
            <small>每轮随朗读听取插话，最长 65 秒。切出窗口或静音即关闭。</small>
          </label>}
          {status==='speaking'&&(!listening||listening.out)&&<button onClick={stopOutput}><Volume2 size={15}/>停止朗读</button>}
          {['answering','decoding','starting'].includes(status)&&<button onClick={endTurn}>取消</button>}
          {locked&&room&&<button onClick={stopTask}><CircleStop size={15}/>停止任务</button>}
          <button className="roomStop" onClick={hang}><PhoneOff size={15}/>挂断</button>
        </div>
        </>}
        </>}
      </div>
    </>}
  </Dialog>
}
