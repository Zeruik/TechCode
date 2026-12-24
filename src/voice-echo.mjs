import {frameSize} from './voice-duplex.mjs'

// The browser already requests echo cancellation. This is a residual filter
// for a time-aligned copy of the current local reply. Keep only a short list
// of path delays and gains. A different buffer starts with no learned path.
const floor=.00045**2*frameSize
const span=1600
const power=a=>{
  let energy=0
  for(let i=0;i<frameSize;i++)energy+=a[i]*a[i]
  return energy
}
function compare(input,output,at,energy){
  let xy=0,xx=0
  for(let i=Math.max(0,-at);i<frameSize;i++){
    const x=output[at+i]
    xy+=x*input[i]
    xx+=x*x
  }
  return xx>floor?{at,gain:xy/xx,score:xy*xy/(xx*energy)}:null
}
// Sample the input sparsely but slide the reference by a single sample.
// Reject weak or aliased correlations again at full resolution.
function locate(input,output,from,to,energy){
  let best=0,where=null,yy=0
  for(let i=0;i<frameSize;i+=6)yy+=input[i]*input[i]
  if(yy<floor/6)return null
  for(let at=Math.max(from,-frameSize+64);at<=to;at++){
    let xy=0,xx=0
    for(let i=at<0?Math.ceil(-at/6)*6:0;i<frameSize;i+=6){
      const x=output[at+i]
      xy+=x*input[i]
      xx+=x*x
    }
    if(xx>floor/6&&xy*xy>best*xx){
      best=xy*xy/xx
      where=at
    }
  }
  if(where===null||best<.31*yy)return null
  // A stride can alias a repeated pattern. Refine the best lag against
  // the untouched full block before changing any microphone samples.
  let match=compare(input,output,where,energy)
  for(let i=1;i<=5&&(!match||match.score<.9999);i++)for(const at of [where-i,where+i]){
    if(at<from||at>to)continue
    const candidate=compare(input,output,at,energy)
    if(candidate&&(!match||candidate.score>match.score))match=candidate
  }
  return match
}

function add(buffer,ref,at,gain){
  for(let i=Math.max(0,-at);i<frameSize;i++)buffer[i]+=gain*ref[at+i]
}
function learn(block,ref,at,gain,energy,residual,taps=[{delay:0,gain}]){
  residual.set(block)
  for(const tap of taps)add(residual,ref,at-tap.delay,-tap.gain)
  while(taps.length<5){
    const left=power(residual)
    if(left<=floor||left<energy*.0001)break
    const found=locate(residual,ref,at-span,at-1,left)
    if(!found||found.score<.32||Math.abs(found.gain)>Math.abs(gain)*.85||
      taps.some(t=>t.delay===at-found.at))break
    taps.push({delay:at-found.at,gain:found.gain})
    add(residual,ref,found.at,-found.gain)
    // Reflections can be correlated with the direct path. Refit the few
    // gains on the residual, never adapt to the words of another speaker.
    for(let i=0;i<3;i++)for(const tap of taps){
      const pos=at-tap.delay
      const offset=compare(residual,ref,pos,1)?.gain||0
      tap.gain+=offset
      add(residual,ref,pos,-offset)
    }
  }
  if(taps.some(t=>Math.abs(t.gain)>4))return
  return {left:power(residual),taps}
}
export class PlaybackEcho{
  constructor(){
    this.work=new Float32Array(frameSize)
    this.reset()
  }
  reset(){
    this.source=null
    this.next=-1
    this.gaps=0
    this.tail=0
    this.taps=[]
    this.work.fill(0)
  }
  filter(block,speaker,near=false){
    const ref=speaker?.samples,played=speaker?.book?.played
    if(!ref||!Number.isInteger(played)){
      if(this.source)this.reset()
      return
    }
    if(this.source?.deref()!==ref){
      this.reset()
      this.source=new WeakRef(ref)
    }
    // Only the in-flight tail is relevant once playback has stopped.
    // A user repeating the reply later must not match a frozen clock.
    if(speaker.held){
      if(++this.tail>15){this.next=-1;this.taps=[];return}
    }else this.tail=0
    const learning=!near&&!speaker.held
    const rendered=speaker.rendered
    const from=Math.max(64-frameSize,played-4800)
    const to=Math.min(Number.isInteger(rendered)?rendered-frameSize:played,ref.length-frameSize,played+4800)
    const energy=power(block)
    const next=this.next
    const tracked=next>=0&&next>=from&&next<=to&&this.gaps<5
    if(tracked){
      this.next+=frameSize
      this.gaps++
    }else this.next=-1
    if(energy<floor||from>to)return
    const work=this.work
    try{
      let aligned,shift=0
      if(tracked){
        for(const drift of [0,-1,1,-2,2]){
          const at=next+drift
          if(at<from||at>to)continue
          work.fill(0)
          for(const tap of this.taps)add(work,ref,at-tap.delay,tap.gain)
          const match=compare(block,work,0,energy)
          if(match&&match.score>.32&&match.gain>.5&&match.gain<1.6&&(!aligned||match.score>aligned.score)){
            aligned=match
            shift=drift
            if(match.score>.9999)break
          }
        }
      }
      let at=aligned?next+shift:null
      // Lock only to clean playback. If someone joins a known reply, keep
      // their residual instead of blanking a block that also contains echo.
      if(learning&&(!aligned||aligned.score<.9997)){
        const main=locate(block,ref,from,to,energy)
        if(main&&main.score>.65&&Math.abs(main.gain)<=4){
          let trial=learn(block,ref,main.at,main.gain,energy,work)
          // The first blocks have no long reflections yet. Extend known
          // delays before replacing them with a coincidental fit to one
          // voiced syllable. Do not learn from a weak match or double talk.
          if(aligned?.score>.85&&main.at===at&&this.taps.length>1&&this.taps.length<5){
            const seeded=learn(block,ref,at,main.gain,energy,work,this.taps.map(t=>({...t})))
            if(seeded&&(!trial||seeded.left<trial.left))trial=seeded
          }
          if(trial&&trial.left<energy*.018&&(!aligned||trial.left<energy*(1-aligned.score))){
            this.taps=trial.taps
            at=main.at
            aligned=null
          }
        }
      }
      if(at===null)return
      if(learning&&aligned?.score>.985)for(const t of this.taps)t.gain*=aligned.gain
      this.next=at+frameSize
      this.gaps=0
      for(const tap of this.taps)add(block,ref,at-tap.delay,-tap.gain)
      // Speech recognizers can normalize an otherwise inaudible copy
      // back into words. Silence only a faint, highly correlated remainder.
      if(power(block)<Math.min(frameSize*.006**2,energy*.025))return block.fill(0)
      for(let i=0;i<frameSize;i++)block[i]=Math.max(-1,Math.min(1,block[i]))
    }finally{work.fill(0)}
  }
}
