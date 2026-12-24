// Runs on the audio thread. The node is connected with zero outputs so its
// input cannot reach the speakers. Default to one short reply and bound
// longer grants independently of the UI. Open dictation is a separate mode.
class VoiceInput extends AudioWorkletProcessor {
  constructor(options){
    super()
    const {mode,limit}=options?.processorOptions||{}
    this.limit=mode==='dictation'?Infinity:
      mode==='reply'&&Number.isSafeInteger(limit)&&limit>=750&&limit<=3250?limit:750
    // A layout or a GC pause can leave the renderer behind. Audio still
    // arrives in 20 ms blocks. Keep continuous input bounded at 600 ms
    // (38,400 bytes of PCM) without holding frames back on the normal path.
    // A single reply retains its tighter 200 ms limit.
    this.backlog=mode==='dictation'?30:10
    this.frame=new Float32Array(320)
    this.offset=this.seq=this.unread=0
    this.port.onmessage=e=>{
      if(e.data==='read')this.unread=Math.max(0,this.unread-1)
      if(e.data==='end'){this.frame.fill(0);this.ended=true;this.port.close()}
    }
  }
  process(inputs){
    if(this.ended)return false
    const block=inputs[0]?.[0]
    if(!block)return true
    for(let i=0;i<block.length;i++){
      this.frame[this.offset++]=block[i]
      if(this.offset===320){
        if(this.unread>=this.backlog){
          this.frame.fill(0)
          this.ended=true
          this.port.postMessage({overrun:true})
          return false
        }
        this.port.postMessage({block:this.frame,seq:this.seq++},[this.frame.buffer])
        this.frame=new Float32Array(320)
        this.offset=0;this.unread++
        if(this.seq>=this.limit){
          // Returning false alone is not a guarantee on a connected source.
          this.ended=true
          return false
        }
      }
    }
    return true
  }
}
registerProcessor('techcode-voice-input',VoiceInput)
