import {frameSize,similar} from './voice-duplex.mjs'
import {voiceIntent,joinDictation,voiceQuestionLimit,voiceNoteLimit} from './live-captions.mjs'
import {LiveSpeaker} from './voice-output.mjs'

const ignore=()=>{}
const localWarning='有声音未能确认，请检查草稿。'
const outputWarning='本机朗读不可用，回复已显示为文字。'

// 20 ms blocks, at most two preceding frames retained. This detector can
// temporarily pause audio but never send a question, much less a tool action.
export class SpeechGate {
  constructor(){
    this.previous=new Float32Array(frameSize)
    this.older=new Float32Array(frameSize)
    this.reset()
  }
  reset(){
    this.previous.fill(0);this.older.fill(0)
    this.loud=0;this.silence=100;this.near=false
  }
  feed(block,speaker){
    let energy=0,crossings=0
    for(let i=0;i<block.length;i++){
      const n=block[i]
      energy+=n*n
      if(i&&n*block[i-1]<0)crossings++
    }
    const audible=energy>frameSize*.012**2
    const echo=audible&&speaker?.samples&&similar(block,speaker.samples,speaker.book.played,this.previous,this.older)
    this.older.set(this.previous)
    this.previous.set(block)
    if(echo)block.fill(0)
    if(audible&&!echo&&crossings>0&&crossings<145){
      this.loud++
      if(this.loud>=3)this.near=true
      if(this.near||this.loud>=2)this.silence=0
    }else{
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
    this.gate=new SpeechGate()
    this.closed=false
    this.warning=''
    this.resetInput()
  }
  resetInput(){
    this.phrases=[]
    this.draft=''
    this.unclear=false
    this.verifying=false
    this.gate.reset()
    this.samplesSinceText=0
  }
  publish(){
    if(this.closed)return
    const state={mic:this.micState,verifying:this.verifying,stage:this.turn?.stage||'',held:!!this.gate.near,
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
        if(this.gate.feed(block,player)){
          if(this.gate.loud===3)this.warning=''
          player?.hold(true)
          if(this.gate.loud===3)this.publish()
        }
      },
      commit:segments=>{
        if(!same())return
        this.phrases.push(...segments)
        this.samplesSinceText=0
      },
      report:state=>{
        if(!same())return
        this.micState=state.phase
        if(this.draft!==(state.draft||''))this.samplesSinceText=0
        this.draft=state.draft||''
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
    this.preserve()
    this.resetInput()
    this.turn?.player?.hold(false)
    this.publish()
  }
  preserve(){
    const question=joinDictation('',[...this.phrases,{text:this.draft}])
    if(question)this.line({question,review:true})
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
    const intent=voiceIntent(text,reference)
    const review=this.unclear||this.phrases.some(p=>p.review)||text.length>voiceQuestionLimit||intent==='review'
    const ids=this.phrases.map(p=>p.id)
    const alternate=this.phrases.length===1?this.phrases[0].alternate:null
    const alternative=alternate?voiceIntent(alternate,reference):null
    this.resetInput()
    this.warning=''
    if(intent==='echo'){
      turn?.player?.hold(false)
    }else if(intent==='quiet'||alternative==='quiet'){
      this.stopReply()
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
      this.line({question:text,review:true,alternate})
      this.warning=text.length>voiceQuestionLimit?'长段已留在通话中，请分段提问。':'识别不确定，请核对。多人同时说话请丢弃重录。'
    }else{
      const previous=this.stopReply(null,true)
      this.ask(text,ids,previous)
    }
  }
  recentAnswer(){
    return performance.now()-this.lastSpokenAt<1800?this.spoken:''
  }
  async ask(question,ids,previous){
    const serial=this.next()
    const turn=this.turn={serial,stage:'answering',question}
    const same=()=>!this.closed&&this.turn===turn
    const rpc=(kind,fields={})=>this.rpc(kind,{serial,...fields})
    this.line({serial,question})
    this.publish()
    try{
      const response=rpc('ask',{conversation:this.id,token:this.input.token,ids,narrate:true,duplex:true,previous})
      // Send after the replacement so the host can join consecutive speech.
      // On rejection, the old generation must still be silenced.
      if(previous)this.cancelSerial(previous)
      const answer=await response
      if(!same())return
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
      if(same())this.stopReply(turn.answer?outputWarning:error.message)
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
    this.remember(turn)
    // Both may race with the transition from answering to playback. The
    // host checks serials on both requests and ignores a late stop.
    if(!continuing)this.cancelSerial(turn.serial)
    this.line({serial:turn.serial,stopped:true,joined:continuing&&!turn.answer,error:reason})
    this.warning=reason||''
    this.publish()
    return turn.serial
  }
  close(reason){
    if(this.closed)return
    this.closed=true
    this.input?.cancel()
    this.input=null
    this.stopReply()
    this.preserve()
    this.resetInput()
    this.spoken=''
    this.finish(reason)
  }
}
