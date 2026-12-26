import {frameSize} from './voice-duplex.mjs'
import {PlaybackEcho} from './voice-echo.mjs'
import {voiceIntent,joinDictation,reviewedCaption,voiceQuestionLimit,voiceNoteLimit} from './live-captions.mjs'
import {CallMarks} from './room-evidence.mjs'
import {LiveSpeaker} from './voice-output.mjs'

const ignore=()=>{}
const localWarning='有声音未能确认，请检查草稿。'
const outputWarning='本机朗读不可用，回复已显示为文字。'

// 20 ms blocks. Only the current player can supply a reference. This detector can
// temporarily pause audio but never send a question, much less a tool action.
export class SpeechGate {
  constructor(){
    this.echo=new PlaybackEcho()
    this.reset()
  }
  reset(){
    this.echo.reset()
    this.loud=0;this.silence=100;this.near=false
    this.onset=0;this.gap=0
  }
  feed(block,speaker){
    this.echo.filter(block,speaker,this.near)
    let energy=0,crossings=0
    for(let i=0;i<block.length;i++){
      const n=block[i]
      energy+=n*n
      if(i&&n*block[i-1]<0)crossings++
    }
    // A word may begin with a long unvoiced sound. Only give a short
    // burst credit when followed immediately by a voiced block. A hiss,
    // background fan or isolated transient cannot pause the reply alone.
    const onset=this.onset>=2&&this.onset<=7&&this.gap<=2
    const audible=energy>frameSize*.012**2
    if(audible&&crossings>0&&crossings<145){
      this.loud=onset?3:this.loud+1
      this.onset=this.gap=0
      if(this.loud>=3)this.near=true
      if(this.near||this.loud>=2)this.silence=0
    }else{
      if(energy>frameSize*.007**2&&crossings>=165&&crossings<265){
        this.onset++
        this.gap=0
      }else if(++this.gap>2)this.onset=0
      this.loud=0
      this.silence=Math.min(this.silence+1,200)
    }
    return this.near
  }
}

// A call owns one continuous ASR grant. Model and output generations are
// shorter lived. Changing either of them never reopens a microphone.
export class LiveConversation {
  constructor({mic,rpc,next,emit,line,finish,speaker=options=>new LiveSpeaker(options)}){
    Object.assign(this,{mic,rpc,next,emit,line,finish,speaker})
    this.id=crypto.randomUUID()
    this.frames=0
    this.gate=new SpeechGate()
    this.closed=false
    this.warning=''
    this.resetInput()
  }
  forgetOption(){
    clearTimeout(this.optionTimer)
    this.option=null
  }
  choose(key,choice){
    const candidate=this.option
    if(this.closed||this.turn||!candidate||candidate.key!==key||!this.input||this.micState!=='listening'||
      this.draft||this.phrases.length||this.gate.near||this.verifying)return false
    const text=choice==='original'?candidate.text:choice==='alternate'?candidate.alternate:null
    if(!text||voiceIntent(text)!=='ask')return false
    this.forgetOption()
    this.warning=''
    this.ask(text,candidate.ids,undefined,{key,choice})
    return true
  }
  resetInput(){
    this.forgetOption()
    this.phrases=[]
    this.draft=''
    this.unclear=false
    this.verifying=false
    this.gate.reset()
    this.samplesSinceText=0
  }
  waitLonger(on){
    if(this.closed)return
    this.deliberate=on===true
    this.publish()
  }
  monitor(on){
    this.meter?.close()
    this.meter=on&&!this.closed&&this.micState==='listening'?new CallMarks(this.frames):null
    this.marks=[]
    this.publish()
  }
  publish(){
    if(this.closed)return
    const state={mic:this.micState,option:this.option?.key,deliberate:!!this.deliberate,monitoring:!!this.meter,marks:this.marks,verifying:this.verifying,stage:this.turn?.stage||'',held:!!this.gate.near,
      text:joinDictation('',this.phrases),draft:this.draft,warning:this.warning}
    const key=JSON.stringify(state)
    if(key!==this.last){this.last=key;this.emit(state)}
  }
  start(){
    if(this.closed||this.input)return
    this.micState='opening'
    this.warning=''
    const same=()=>!this.closed&&this.input===input
    const input=this.input=this.mic({
      conversation:this.id,
      frame:block=>{
        if(!same())return block.fill(0)
        this.samplesSinceText++
        const player=this.turn?.player
        this.frames++
        const near=this.gate.feed(block,player)
        if(this.meter){
          try{
            const marks=this.meter.push(block)
            // A quiet call may never emit an ASR report. Update and age
            // the local list on its own two-second boundary.
            if(marks){this.marks=marks;this.publish()}
          }catch{this.monitor(false)}
        }
        if(near){
          if(this.gate.loud===3){this.forgetOption();this.warning=''}
          player?.hold(true)
          if(this.gate.loud===3)this.publish()
        }
      },
      commit:segments=>{
        if(!same())return
        this.forgetOption()
        this.phrases.push(...segments)
        // A second local reading of the same, unchanged final caption
        // already spent time waiting for speech. Do not wait twice.
        // New words in the accompanying report reset the counter below.
        if(this.verifying&&!this.unclear&&segments.length===1&&!segments[0].review&&
          this.draft===segments[0].text)this.draft=''
        else this.samplesSinceText=0
      },
      report:state=>{
        if(!same())return
        this.micState=state.phase
        if(this.draft!==(state.draft||''))this.samplesSinceText=0
        this.draft=state.draft||''
        if(this.draft||state.unclear||state.verifying)this.forgetOption()
        this.unclear||=!!state.unclear
        this.verifying=!!state.verifying
        this.settle()
        this.publish()
      },
      finished:warning=>{if(same())this.close(warning||'通话已结束，录音不会自动恢复。')}
    })
    this.publish()
    input.start()
  }
  mute(){
    if(this.closed||!this.input)return
    const input=this.input
    this.input=null
    input.cancel()
    this.micState='muted'
    this.monitor(false)
    this.preserve()
    this.resetInput()
    this.turn?.player?.hold(false)
    this.publish()
  }
  preserve(){
    const question=joinDictation('',[...this.phrases,{text:this.draft}])
    const alternate=!this.draft&&this.phrases.length===1?this.phrases[0].alternate:null
    if(question)this.line({question,review:true,...(alternate?{alternate}:{})})
  }
  settle(){
    const gate=this.gate
    const text=joinDictation('',this.phrases)
    if(text.length>voiceNoteLimit){this.close('本次要点已满，请先挂断并整理。');return}
    if(this.draft){
      // A provisional caption is never sent, even if the recognizer stalls.
      if(!this.verifying&&gate.silence>=130&&this.samplesSinceText>=130){
        this.preserve()
        this.warning=localWarning
        this.resetInput()
        this.turn?.player?.hold(false)
      }
      return
    }
    if(!text){
      if(gate.silence>=65){
        if(this.unclear)this.warning=localWarning
        gate.near=false
        this.unclear=false
        this.turn?.player?.hold(false)
      }
      return
    }
    // Wait for an actual gap in the user's speech, not the model's clock.
    if(gate.silence<33||this.samplesSinceText<4)return
    const turn=this.turn
    const reference=turn?.answer||this.recentAnswer()
    // A locally detected interruption may be the very stop phrase the
    // reply was explaining. Text overlap alone cannot overrule that cue.
    // This can stop this player's audio only, never the desktop task.
    const classify=value=>gate.near&&voiceIntent(value)==='quiet'?'quiet':voiceIntent(value,reference)
    const intent=classify(text)
    const review=this.unclear||this.phrases.some(p=>p.review)||text.length>voiceQuestionLimit||intent==='review'
    const ids=this.phrases.map(p=>p.id)
    const alternate=this.phrases.length===1?this.phrases[0].alternate:reviewedCaption(this.phrases,'alternate')
    const alternative=alternate?classify(alternate):null
    // This setting only delays handing a question to the model. It does
    // not delay barge-in, explicit stop cues or the display of subtitles.
    if(this.deliberate&&gate.silence<100&&intent!=='quiet'&&alternative!=='quiet'&&
      intent!=='echo'&&intent!=='ignore')return
    const selectable=review&&!this.unclear&&intent==='ask'&&reviewedCaption(this.phrases,'original')===text
    this.resetInput()
    this.warning=''
    if(intent==='quiet'||alternative==='quiet'){
      this.stopReply()
    }else if(intent==='echo'){
      turn?.player?.hold(false)
    }else if(intent==='ignore'||(alternative==='ignore'&&text.length<=3&&!this.unclear)){
      // A second local reading of a brief backchannel may resume playback.
      // Neither reading may become a question or change task state.
      if(intent!=='ignore')this.line({question:text,review:true,alternate})
      turn?.player?.hold(false)
    }else if(review){
      // A substantial new utterance must not unpause an obsolete reply
      // while the speaker is resolving two different readings.
      if(alternate||text.length>=3)this.stopReply()
      else turn?.player?.hold(false)
      if(selectable&&!this.turn){
        this.option={ids,key:crypto.randomUUID(),text,alternate:alternative==='ask'?alternate:null}
        this.optionTimer=setTimeout(()=>{this.forgetOption();this.publish()},55000)
        this.optionTimer.unref?.()
      }
      this.line({question:text,review:true,alternate,...(this.option?{option:this.option.key,canPickAlt:!!this.option.alternate}:{})})
      this.warning=text.length>voiceQuestionLimit?'长段已留在通话中，请分段提问。':'识别不确定，请核对。多人同时说话请丢弃重录。'
    }else{
      const previous=this.stopReply(null,true)
      this.ask(text,ids,previous)
    }
  }
  recentAnswer(){
    return performance.now()-this.lastSpokenAt<1800?this.spoken:''
  }
  async ask(question,ids,previous,pick){
    const serial=this.next()
    const turn=this.turn={serial,stage:'answering',question}
    const same=()=>!this.closed&&this.turn===turn
    const rpc=(kind,fields={})=>this.rpc(kind,{serial,...fields})
    this.line({serial,question,...(pick?{corrects:pick.key}:{})})
    this.publish()
    try{
      const response=rpc('ask',{conversation:this.id,token:this.input.token,ids,narrate:true,duplex:true,streaming:true,previous,
        ...(pick?{choice:pick.choice,confirmed:true}:{})})
      // Send after the replacement so the host can join consecutive speech.
      // On rejection, the old generation must still be silenced.
      if(previous)this.cancelSerial(previous)
      const answer=await response
      if(!same())return
      if(answer?.streaming){
        if(previous&&answer.joined===previous)this.line({serial:previous,joined:true})
        await this.playSentences(turn,rpc,same)
        return
      }
      turn.answer=answer
      turn.stage='preparing'
      this.line({serial,answer})
      this.publish()
      const sample=await rpc('renderSpeech')
      if(!same()){sample.pcm?.fill(0);return}
      const player=turn.player=this.speaker({
        heard:event=>{
          if(!same())return
          rpc('heard',event).catch(error=>{if(same())this.stopReply(error.message)})
        },
        done:error=>{
          if(!same())return
          if(error){this.stopReply(outputWarning);return}
          this.remember(turn)
          this.turn=null
          this.publish()
        }
      })
      player.hold(this.gate.near)
      await player.start(sample)
      if(!same())return
      turn.stage='speaking'
      this.publish()
    }catch(error){
      if(same())this.stopReply(turn.audioError||(!turn.streaming&&turn.answer)?outputWarning:error.message)
    }
  }
  async playSentences(turn,rpc,same){
    turn.streaming=true
    turn.answer=''
    for(let part=0;same();part++){
      const sample=await rpc('nextSpeech',{part})
      if(!same()){sample.pcm?.fill(0);return}
      if(sample.done){
        this.remember(turn)
        this.turn=null
        this.publish()
        return
      }
      if(sample.part!==part||!sample.text){
        sample.pcm?.fill(0)
        throw Error(outputWarning)
      }
      turn.answer+=sample.text
      this.line({serial:turn.serial,answer:turn.answer})
      if(sample.punctuation)continue
      if(sample.silent){
        this.warning=outputWarning
        this.publish()
        continue
      }
      const receipts=[]
      await new Promise((resolve,reject)=>{
        const player=turn.player=this.speaker({
          heard:event=>{
            if(!same())return
            // The final callback may arrive just before the final IPC reply.
            // Do not request a successor until the host accepted this part.
            receipts.push(rpc('heard',{...event,part}).catch(()=>{if(same())this.stopReply(outputWarning)}))
          },
          done:error=>{
            if(error){turn.audioError=true;reject(error)}
            else resolve()
          }
        })
        turn.cancelPlayback=resolve
        player.hold(this.gate.near)
        player.start(sample).then(()=>{
          if(!same()||player.closed)return
          turn.stage='speaking'
          this.publish()
        }).catch(reject)
      })
      turn.cancelPlayback=null
      if(!same())return
      await Promise.all(receipts)
      if(!same())return
      this.remember(turn)
      turn.player=null
      turn.stage='answering'
      this.publish()
    }
  }
  remember(turn){
    if(turn.player&&turn.answer){
      this.spoken=turn.answer
      this.lastSpokenAt=performance.now()
    }
  }
  cancelSerial(serial){
    this.rpc('interrupt',{serial}).catch(ignore)
    this.rpc('silence',{serial}).catch(ignore)
  }
  stopReply(reason,continuing=false){
    const turn=this.turn
    if(!turn)return
    this.turn=null
    turn.player?.close()
    turn.cancelPlayback?.()
    this.remember(turn)
    // Both may race with the transition from answering to playback. The
    // host checks serials on both requests and ignores a late stop.
    if(!continuing)this.cancelSerial(turn.serial)
    this.line({serial:turn.serial,stopped:true,error:reason})
    this.warning=reason||''
    this.publish()
    return turn.serial
  }
  close(reason){
    if(this.closed)return
    this.closed=true
    this.monitor(false)
    this.input?.cancel()
    this.input=null
    this.stopReply()
    this.preserve()
    this.resetInput()
    this.spoken=''
    this.finish(reason)
  }
}
