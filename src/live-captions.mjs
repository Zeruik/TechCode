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

// Highlight a disagreement without guessing which recognizer is right.
// Split by code point so a glyph outside the BMP can't be cut in half.
export function readingDiff(text,other){
  if(!other||text===other)return [text,'','']
  const a=Array.from(text),b=Array.from(other)
  const common=Math.min(a.length,b.length)
  let i=0,j=0
  while(i<common&&a[i]===b[i])i++
  while(i+j<common&&a[a.length-1-j]===b[b.length-1-j])j++
  return [a.slice(0,i).join(''),a.slice(i,a.length-j).join(''),a.slice(a.length-j).join('')]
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

// Keep a single ongoing utterance past the usual one-minute lifetime
// only while new final segments keep arriving. A recognizer stall, pause,
// change of speaker grant or ambiguity must not resurrect an old prefix.
const fresh=60000,continuousGap=8000,settleWindow=5000
function retain(rows,now){
  const last=rows.at(-1)
  const live=last&&now-last.at<=settleWindow
  let start=rows.length,chars=0,next=last?.at,unbroken=live
  while(start>0){
    const row=rows[start-1]
    if(next-row.at>continuousGap)unbroken=false
    if(!unbroken&&now-row.at>fresh)break
    chars+=row.text.length
    if(chars>voiceQuestionLimit)break
    next=row.at
    start--
  }
  return start?rows.slice(start):rows
}

export class FinalCaptions {
  constructor(now=()=>performance.now()){
    this.time=now
    this.next=0
    this.rows=[]
    this.draft=false
  }
  clear(){this.rows=[];this.draft=false;this.option=null}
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
    // Keep only the last disputed reading for an explicit correction.
    // A draft, gap, new speech or recognition on another grant invalidates it.
    if(this.draft||segments.length||result.verifying)this.option=null
    if(!this.draft&&!result.missed&&!result.verifying&&segments.length===1&&segments[0].review){
      const {id,text,alternate}=segments[0]
      this.option={id,text,alternate,at:now}
    }
    this.rows=retain(this.rows,now)
    return {...result,segments}
  }
  claimReview(ids,choice){
    const row=this.option
    const text=choice==='original'?row?.text:choice==='alternate'?row?.alternate:null
    if(!row||this.draft||this.time()-row.at>fresh||!Array.isArray(ids)||ids.length!==1||
      row.id!==ids[0]||typeof text!=='string'||!text.trim()||text.length>voiceQuestionLimit||voiceIntent(text)!=='ask')
      throw Error('字幕已变化，请重新说一遍。')
    this.clear()
    return text
  }
  claim(ids){
    const rows=this.rows=retain(this.rows,this.time())
    const tail=Array.isArray(ids)&&ids.length>0&&ids.length<=rows.length?rows.slice(-ids.length):[]
    if(!tail.length||this.draft||!tail.every((r,i)=>r.id===ids[i]))
      throw Error('字幕已变化，请重新说一遍。')
    this.clear()
    return joinDictation('',tail)
  }
}
