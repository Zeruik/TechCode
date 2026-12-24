// An optional *second* local reading can corroborate a completed caption.
// No fuzzy correction, rubric specific to a demo, or lower SAPI threshold.
// Keep only a rolling PCM tail in RAM during an explicitly enabled call.
const rate=16000
const valid=text=>typeof text==='string'&&/^[\p{Script=Han}\s，。！？、；：]+$/u.test(text)
const letters=text=>text.replace(/[\s，。！？、；：]/gu,'')
// Windows can display a spoken duration as "1 min." inside a Chinese
// sentence. Expand only complete, standalone integer units for comparison.
// Never change a digit, infer clock times or silently use a tentative read.
const units=new Map([['min','分钟'],['sec','秒'],['hr','小时']])
const digits='零一二三四五六七八九'
function forComparison(value){
  if(typeof value!=='string'||!/\p{Script=Han}/u.test(value))return value
  return value.replace(/(^|[\p{Script=Han}\s，。！？、；：])([1-9]\d?)[ \t]*(min|sec|hr)\.(?=$|[\p{Script=Han}\s，。！？、；：])/gu,(_m,prefix,n,unit)=>{
    const tens=Math.floor(n/10)
    const head=tens?(tens>1?digits[tens]:'')+'十':''
    return prefix+head+(n%10?digits[n%10]:'')+units.get(unit)
  })
}
export function agrees(first,second){
  return valid(first)&&valid(second)&&letters(first).length>=3&&letters(first)===letters(second)
}

export class SentenceReview {
  constructor(worker){
    this.worker=worker
    this.ring=new Int16Array(10*rate)
    this.total=0
    this.queue=[]
    this.closed=false
    this.revoke=()=>{
      this.disabled=true
      this.ring.fill(0)
      for(const item of this.queue){
        item.pcm?.fill(0)
        item.wait=false
        item.invalid=true
        item.row.review=true
        delete item.row.alternate
      }
    }
    if(worker.signal?.aborted)this.revoke()
    else worker.signal?.addEventListener('abort',this.revoke,{once:true})
  }
  record(data){
    if(this.closed||this.disabled)return
    const view=new DataView(data.buffer,data.byteOffset,data.byteLength)
    for(let i=0;i<data.byteLength;i+=2)this.ring[this.total++%this.ring.length]=view.getInt16(i,true)
  }
  excerpt(start,count){
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||count<rate/5||count>rate*8||
        start<Math.max(0,this.total-this.ring.length)||start+count>this.total)return null
    const samples=new Int16Array(count+11200)
    for(let i=0;i<count;i++)samples[3200+i]=this.ring[(start+i)%this.ring.length]
    return samples
  }
  clear(){
    this.worker.signal?.removeEventListener('abort',this.revoke)
    this.closed=true
    this.revoke()
    this.queue=[]
  }
  update({draft,segments,missed}){
    if(this.closed)return {draft:'',segments:[],missed:true}
    if(missed)for(const item of this.queue){item.invalid=true;item.row.review=true;delete item.row.alternate}
    for(const {text,review,start,count} of segments){
      const item={row:{text,review:!!review||!!missed}}
      const reading=forComparison(text)
      // An absent, busy or abstaining verifier does not endorse the
      // recognizer's guess. A tentative alternative is for review only.
      if((!this.disabled||this.worker.signal?.reason==='failed')&&valid(reading))item.row.review=true
      if(!this.disabled&&!missed&&!this.queue.length&&valid(reading)){
        const pcm=this.excerpt(start,count)
        if(pcm){
          item.wait=true
          item.pcm=pcm
          this.worker.read(pcm).then(raw=>{
            if(this.closed||item.invalid)return
            const other=typeof raw==='string'?raw:raw?.tentative
            if(agrees(reading,raw)){
              item.row.text=reading
              item.row.review=false
            }else if(valid(other)&&letters(other)!==letters(text)){
              // Even a high SAPI confidence can hide short homophones.
              // Any disagreement is for the speaker to resolve.
              item.row.review=true
              if(other.length>=2&&other.length<=600)item.row.alternate=other
            }
          }).catch(()=>{}).finally(()=>{pcm.fill(0);item.wait=false})
        }
      }
      this.queue.push(item)
    }
    if(this.queue.length>16)throw Error('听写处理跟不上，请稍后重新开始。')
    const ready=[]
    while(this.queue.length&&!this.queue[0].wait)ready.push(this.queue.shift().row)
    const result={draft:[...this.queue.map(x=>x.row.text),draft].filter(Boolean).join(' '),segments:ready,missed}
    if(this.queue.length)result.verifying=true
    return result
  }
}
