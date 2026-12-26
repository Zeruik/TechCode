// A weak recognition over a few isolated impacts can otherwise turn into
// a made-up question. Store only 10 ms energy and crossing counts, never
// samples. These are grounds to abstain, never to endorse a transcription.
const frame=160,capacity=500
export class CallEnvelope {
  energy=new Float64Array(capacity)
  edges=new Uint8Array(capacity)
  constructor(){this.clear()}
  clear(){
    this.count=this.power=this.changes=this.sign=0
    this.energy.fill(0)
    this.edges.fill(0)
  }
  record(pcm){
    const view=new DataView(pcm.buffer,pcm.byteOffset,pcm.byteLength)
    for(let i=0;i<pcm.byteLength;i+=2){
      const n=view.getInt16(i,true)
      this.power+=n*n
      if(n*this.sign<0)this.changes++
      this.sign=Math.sign(n)
      if(++this.count%frame===0){
        const row=(this.count/frame-1)%capacity
        this.energy[row]=this.power
        this.edges[row]=this.changes
        this.power=this.changes=this.sign=0
      }
    }
  }
  burst(start,count){
    const first=Math.ceil(start/frame),end=Math.floor((start+count)/frame)
    const available=Math.floor(this.count/frame)
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||
      first<Math.max(0,available-capacity)||end>available||end-first<25||end-first>200)return false
    let peak=0,sum=0,broad=0
    for(let i=first;i<end;i++){
      const p=this.energy[i%capacity]
      peak=Math.max(peak,p)
      sum+=p
      if(this.edges[i%capacity]>=21)broad+=p
    }
    if(peak<frame*(32768*.025)**2)return false
    // Multiple isolated, steep attacks, or a single short broadband
    // attack followed by a weak tail. Keep mixed and sustained material.
    let attacks=0,last=first-10,width=0,window=0,max=0,area=0,crest=0,impulses=true
    for(let i=first;i<end;i++){
      const p=this.energy[i%capacity]
      window+=p
      if(i-first>=8)window-=this.energy[(i-8)%capacity]
      max=Math.max(max,window)
      if(p<peak*.08)continue
      if(i-last>=8){
        attacks++
        width=1
        area=crest=0
      }else width+=i-last
      crest=Math.max(crest,p)
      area+=p
      if(width>9||area>crest*4.5)return false
      // A syllable can have several separated energy peaks too. Require
      // *every* attack in a sequence to be short and sharply decaying.
      if(width>6||area>crest*3.3)impulses=false
      last=i
    }
    return attacks>=2?impulses:attacks===1&&max>sum*.8&&broad>sum*.28
  }
}
