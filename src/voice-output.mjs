import {PlaybackLedger,rate} from './voice-duplex.mjs'

const lost=()=>Error('音频顺序或输出时钟已变化，请重新提问。')

// A provisional interruption stops this source immediately. A rejected noise
// may resume only the unplayed suffix, only if this generation still owns it.
// The render clock is ahead of the device, so never acknowledge on pause.
export class LiveSpeaker {
  constructor({heard,done,create=()=>new AudioContext({sampleRate:rate,latencyHint:'interactive'})}){
    this.heard=heard
    this.done=done
    this.create=create
    this.offset=0
    this.held=false
    this.closed=false
  }
  async start({pcm,segments}){
    try{
      if(this.closed)return
      if(!(pcm instanceof Uint8Array)||pcm.byteLength%2!==0||!pcm.byteLength)throw lost()
      const clock=this.clock=this.create()
      if(typeof clock.getOutputTimestamp!=='function'||clock.sampleRate!==rate)throw lost()
      const size=pcm.byteLength/2
      this.book=new PlaybackLedger(this,segments,size)
      this.book.update(this,'received',size)
      const buffer=this.buffer=clock.createBuffer(1,size,rate)
      const target=buffer.getChannelData(0)
      const raw=new DataView(pcm.buffer,pcm.byteOffset,pcm.byteLength)
      for(let i=0;i<size;i++)target[i]=raw.getInt16(2*i,true)/32768
      pcm.fill(0)
      await clock.resume()
      if(this.closed)return
      if(clock.state!=='running')throw lost()
      clock.onstatechange=()=>{if(!this.closed&&clock.state!=='running')this.finish(lost())}
      this.ready=true
      this.play()
      this.timer=setInterval(()=>this.tick(),20)
    }catch(error){this.finish(error)}
    finally{pcm?.fill?.(0)}
  }
  play(){
    if(this.closed||!this.ready||this.held||this.source)return
    const clock=this.clock
    const node=this.source=clock.createBufferSource()
    node.buffer=this.buffer
    node.connect(clock.destination)
    const when=clock.currentTime+.012
    this.startTime=when-this.offset/rate
    this.lastChange=performance.now()
    node.start(when,this.offset/rate)
    // Starting a buffer source may detach the previous channel data.
    this.samples=this.buffer.getChannelData(0)
    this.book.update(this,'queued',this.book.total)
  }
  // Audio that has entered the render graph may be present on a loopback
  // before the device clock acknowledges it. It can be used to cancel echo
  // but must never move the heard ledger or the resume offset forward.
  get rendered(){
    if(!this.source)return this.renderEnd??0
    return Math.min(this.book.total,Math.max(this.book.played,Math.floor((this.clock.currentTime-this.startTime)*rate)))
  }
  tick(){
    if(!this.source||this.closed)return
    try{
      const {contextTime}=this.clock.getOutputTimestamp()
      if(!Number.isFinite(contextTime)||contextTime<0)throw lost()
      const frame=Math.min(this.book.total,Math.max(this.offset,Math.floor((contextTime-this.startTime)*rate)))
      if(frame>this.book.played)this.lastChange=performance.now()
      if(performance.now()-this.lastChange>2000)throw lost()
      for(const event of this.book.update(this,'played',frame))this.heard(event)
      if(frame===this.book.total)this.finish()
    }catch(error){this.finish(error)}
  }
  disconnect(){
    const node=this.source
    this.source=null
    if(!node)return
    try{node.stop()}catch{}
    node.disconnect()
  }
  hold(value){
    if(this.closed||this.held===value)return
    this.held=value
    if(!value){this.play();return}
    if(!this.source)return
    this.tick()
    if(this.closed)return
    this.renderEnd=this.rendered
    this.offset=this.book.played
    this.disconnect()
  }
  finish(error){
    if(this.closed)return
    this.close()
    this.done(error)
  }
  close(){
    if(this.closed)return
    this.closed=true
    clearInterval(this.timer)
    this.disconnect()
    this.book?.close()
    if(this.clock){
      this.clock.onstatechange=null
      this.clock.close().catch(()=>{})
    }
    this.samples?.fill(0)
    this.buffer=this.samples=this.clock=null
  }
}
