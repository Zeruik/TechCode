// Runs on the audio thread. The node is connected with zero outputs so its
// input cannot reach the speakers. Stop at 15 s even if the UI is busy.
class VoiceInput extends AudioWorkletProcessor {
  constructor(){
    super()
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
        if(this.unread>=10){
          this.frame.fill(0)
          this.port.postMessage({overrun:true})
          return false
        }
        this.port.postMessage({block:this.frame,seq:this.seq++},[this.frame.buffer])
        this.frame=new Float32Array(320)
        this.offset=0;this.unread++
        if(this.seq>=750)return false
      }
    }
    return true
  }
}
registerProcessor('techcode-voice-input',VoiceInput)
