// A live question must be made of fresh, contiguous final captions from the
// very same recording. Hypotheses are for display only. No audio lives here.
export const voiceNoteLimit=12000
export const voiceQuestionLimit=600
export const validCallId=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(value)

export function joinDictation(before,segments){
  let value=before
  for(const row of segments){
    if(typeof row?.text!=='string'||!row.text.trim())continue
    const text=row.text.trim()
    const space=/[\p{L}\p{N}]$/u.test(value)&&/^[\p{L}\p{N}]/u.test(text)
    value+=(space?' ':'')+text
  }
  if(value.length>64000)throw Error('草稿已达长度上限，请分段发送。')
  return value
}

const compact=value=>value.toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'')
export function voiceIntent(text,reference=''){
  const words=compact(text)
  if(!words)return 'ignore'
  if(reference&&compact(reference).includes(words))return 'echo'
  if(/^(?:请|小红)?(?:停|停下|停一下|暂停|等下|等等|等会儿?|等一等|等一下|先停(?:一下)?|先别说(?:了)?|别说了?|别读了|不用说了|停止朗读|停止说话|打住|打断一下|安静|(?:please)?(?:stop|pause|wait|holdon|stoptalking)(?:please)?)$/u.test(words))return 'quiet'
  if(/^(?:嗯哼|嗯|唔|噢|呃|啊|哦|好|对|好的|是的|知道了|是啊|没错|我在听|你继续|isee|goon|uhhuh|ok|okay|yes|yeah|right|uhh?|m+h*m+)+$/u.test(words))return 'ignore'
  return words.length<2?'review':'ask'
}

export class FinalCaptions {
  constructor(now=()=>performance.now()){
    this.time=now
    this.next=0
    this.rows=[]
    this.draft=false
  }
  clear(){this.rows=[];this.draft=false}
  observe(result){
    if(result.missed)this.clear()
    this.draft=!!result.draft
    const now=this.time()
    const segments=result.segments.map(row=>{
      const segment={...row,id:++this.next,review:!!(row.review||result.missed)}
      if(segment.review)this.rows=[]
      else this.rows.push({id:segment.id,text:row.text,at:now})
      return segment
    })
    this.rows=this.rows.slice(-64).filter(row=>now-row.at<=60000)
    return {...result,segments}
  }
  claim(ids){
    const rows=this.rows
    const tail=Array.isArray(ids)&&ids.length>0&&ids.length<=rows.length?rows.slice(-ids.length):[]
    if(!tail.length||this.draft||this.time()-tail[0].at>60000||!tail.every((r,i)=>r.id===ids[i]))
      throw Error('字幕已变化，请重新说一遍。')
    this.clear()
    return joinDictation('',tail)
  }
}
