// 16 kHz mono throughout. Device timestamps track *delivered* frames, not
// provider bytes, wall clock time, or the audio graph's render-ahead clock.
import {wave} from './audio.mjs'
export const rate=16000,frameSize=320
const integer=n=>Number.isSafeInteger(n)&&n>=0
const blocked=()=>Error('音频顺序或输出时钟已变化，请重新提问。')

// The per-reply option can cover a longer narration only when explicitly
// selected. The duration derives from the rendered audio, never an IPC timeout.
export function listeningLimit(frames,wholeReply=false){
  if(!integer(frames)||frames<1||frames>65*rate)throw blocked()
  return wholeReply===true?Math.max(15000,Math.ceil(1000*frames/rate)):15000
}

export class PlaybackLedger{
  constructor(identity,segments,total){
    if(!identity||!integer(total)||!total||total>65*rate||!Array.isArray(segments)||!segments.length||
      segments.at(-1).until!==total||segments.some(({end,until},i)=>!integer(end)||!integer(until)||
        end<=(segments[i-1]?.end??0)||until<=(segments[i-1]?.until??0)))throw blocked()
    this.identity=identity;this.segments=segments;this.total=total
    this.received=this.queued=this.played=this.index=0
    this.closed=false
  }
  update(id,stage,n){
    if(this.closed||id!==this.identity)return []
    const bound=({received:this.total,queued:this.received,played:this.queued})[stage]
    if(!integer(bound)||!integer(n)||n<this[stage]||n>bound){this.close();throw blocked()}
    this[stage]=n
    const delivered=[]
    while(this.index<this.segments.length&&this.segments[this.index].until<=this.played){
      delivered.push({end:this.segments[this.index++].end,through:this.played})
    }
    return delivered
  }
  close(){
    this.closed=true
    return {received:this.received,queued:this.queued,played:this.played,end:this.segments[this.index-1]?.end||0}
  }
}

export const supportsCorrection=(language='zh-CN')=>['zh','zh-CN','en','en-US'].includes(language)

export function correction(caption,reference){
  if(!caption||caption.uncertain!==false||typeof caption.text!=='string')return false
  const clean=s=>s.toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'')
  const t=clean(caption.text)
  // An uncertain, repeated or back-channel utterance cannot stop playback.
  // Even a positive result is ONLY a stop for this one audio output.
  if(t.length<2||clean(reference).includes(t)||/^(嗯|啊|噢|哦|好|对|好的|是的|知道了|ok|okay|yes|yeah|right|uhh?|m+h*m+)+$/u.test(t))return false
  // A reference to a control or the word itself is not a request to interrupt.
  if(/^(?:请)?(?:暂停|停一下|等一下|先停)(?:键|按钮|图标|这个词|这句话|怎么说|的意思|是什么意思|符号|命令|快捷键)/u.test(t)
    || /^(?:please\s+)?(?:stop|wait)\s+(?:button|key|sign|command|icon|symbol|watch)\b/iu.test(caption.text.trim()))return false
  if(/^(?:不对|等等|停下|(?:请)?停一下|先停|暂停|等一下|等一等|不要继续|先别说|别说|打住|我说的|我是说|改成|不是)/u.test(t))return true
  // Match whole cues before stripping spaces: "waiting" and "stopwatch" are not requests.
  return /^(?:please\s+)?(?:stop|wait|hold\s+on|actually|no[,，]?\s+i\s+think)(?=$|[\p{P}\s])/iu.test(caption.text.trim())
}

// Short-lived waveform similarity for echo rejection. No speech or speaker
// embedding is learned. If the reference is missing, do not auto-interrupt.
export function similar(block,reference,at,previous,older){
  let energy=0
  for(let i=0;i<block.length;i+=4)energy+=block[i]*block[i]
  if(energy<.002)return false
  const from=Math.max(0,at-4800),to=Math.min(at+480,reference.length-block.length)
  // Test multiple lags, including the shifted echo of a previous block.
  for(let start=from;start<=to;start+=4){
    let xy=0,xx=0
    for(let i=0;i<block.length;i+=4){
      const x=reference[start+i]
      xy+=block[i]*x;xx+=x*x
    }
    if(xx<=.002||xy*xy<=.46*xx*energy)continue
    // Short vowel fragments often match an unrelated syllable. For a weak
    // match require the preceding two frames to agree at the same delay too.
    if(xy*xy>.98*xx*energy||start<2*frameSize)return true
    const agrees=(samples,offset)=>{
      let a=0,b=0,c=0
      for(let i=0;i<frameSize;i+=4){
        const r=reference[start-offset+i],y=samples[i]
        a+=r*y;b+=r*r;c+=y*y
      }
      return b>.002&&c>.002&&a*a>.46*b*c&&a*xy>0
    }
    if(agrees(previous,frameSize)&&agrees(older,2*frameSize))return true
  }
  return false
}
export class NearSpeech{
  constructor(firstFrame=0){
    if(!integer(firstFrame))throw blocked()
    this.samples=new Int16Array(14*rate)
    this.previous=new Float32Array(frameSize)
    this.older=new Float32Array(frameSize)
    this.count=this.loud=this.quiet=this.voiced=this.echo=this.second=0
    this.ducked=false;this.closed=false;this.next=firstFrame
  }
  push(seq,block,reference,frame){
    if(this.closed)return 'closed'
    if(!(block instanceof Float32Array)||block.length!==frameSize||seq!==this.next++||
        !(reference instanceof Float32Array)||!integer(frame)){
      this.clear()
      throw blocked()
    }
    // 300 ms pre-roll, never retain seconds of unrelated room sound.
    if(!this.ducked&&this.count>=15*frameSize){
      this.samples.copyWithin(0,frameSize,this.count)
      this.count-=frameSize
    }
    let energy=0,cross=0
    for(let i=0;i<block.length;i++){
      const sample=Number.isFinite(block[i])?Math.max(-1,Math.min(1,block[i])):0
      this.samples[this.count++]=Math.round(sample*32767)
      energy+=sample*sample
      if(i&&sample*block[i-1]<0)cross++
    }
    const peak=Math.sqrt(energy/block.length)
    const likely=peak>.012&&cross>0&&cross<145
    const echo=likely&&similar(block,reference,frame,this.previous,this.older)
    this.older.set(this.previous)
    this.previous.set(block)
    if(echo)this.echo++
    const near=likely&&!echo
    if(!this.ducked){
      this.loud=near?this.loud+1:0
      if(this.loud<3)return 'monitor'
      this.ducked=true;this.voiced=this.loud;this.second=0
      return 'lower'
    }
    if(near){this.voiced++;this.quiet=0}
    else this.quiet++
    if(echo)this.second++
    if(this.count>=this.samples.length||this.quiet>=15){
      if(this.voiced>=7&&this.second<5)return 'check'
      this.samples.fill(0);this.ducked=false;this.count=this.loud=this.quiet=this.voiced=0
      return 'raise'
    }
    return 'pending'
  }
  take(){
    if(this.closed||!this.ducked||this.voiced<7)throw blocked()
    const wav=wave(new Uint8Array(this.samples.buffer,0,this.count*2),rate)
    this.clear()
    return wav
  }
  clear(){
    this.closed=true
    this.older.fill(0);this.previous.fill(0);this.samples.fill(0);this.count=0;this.ducked=false
  }
}
