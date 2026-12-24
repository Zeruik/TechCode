import {prepareKit} from './voice-package.mjs'
import {startVerifier} from './voice-check.win.mjs'

// The host owns the verifier and its lifetime. A click to load already
// downloaded files does not authorize a download or an audio stream.
export class VoiceKit {
  constructor(dir,{request=fetch,load=prepareKit,start=startVerifier}={}){
    Object.assign(this,{dir,request,load,start})
    this.status={phase:'off'}
  }
  use(download=false){
    if(this.owner)return this.status
    const owner=this.owner=new AbortController()
    const {signal}=owner
    const timer=setTimeout(()=>this.owner===owner&&this.close('failed'),600000)
    timer.unref?.()
    const report=(phase,bytes=0,total=0)=>{
      if(this.owner===owner)this.status={phase,bytes,total}
    }
    report('checking')
    this.load(this.dir,download?this.request:null,signal,report).then(async kit=>{
      if(this.owner!==owner)return
      if(!kit)return this.close('missing')
      report('loading')
      const worker=this.start(kit,signal,()=>{if(this.owner===owner)this.close('failed')})
      await worker.ready
      if(this.owner===owner){
        this.worker=worker
        report('ready')
      }
    }).catch(()=>{if(this.owner===owner)this.close('failed')}).finally(()=>clearTimeout(timer))
    return this.status
  }
  get verifier(){
    const owner=this.owner
    // A failed verifier remains a review requirement across a mic mute.
    // Only an explicit off, retry or leaving this call clears it.
    if(!owner)return this.status.phase==='failed'?{signal:AbortSignal.abort('failed')}:undefined
    return {signal:owner.signal,read:async pcm=>{
      const worker=this.worker
      if(!worker||owner!==this.owner)return ''
      const result=await worker.read(pcm)
      return worker===this.worker&&owner===this.owner?result:''
    }}
  }
  close(phase='off'){
    const owner=this.owner
    this.owner=this.worker=null
    owner?.abort(phase)
    this.status={phase}
    return this.status
  }
}
