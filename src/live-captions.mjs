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

// Only a single ambiguous reading may differ in a confirmed question.
// Other low-confidence words must remain visible in both full readings.
// Never combine several alternatives without a separate manual review.
export function reviewedCaption(rows,choice){
  const uncertain=rows.filter(r=>r.review)
  const choices=uncertain.filter(r=>r.alternate)
  if(!uncertain.length||choices.length>1||!['original','alternate'].includes(choice)||
    rows.some(r=>voiceIntent(r.text)==='quiet'))return null
  const replacement=choice==='alternate'?choices[0]:null
  if(choice==='alternate'&&(!replacement||typeof replacement.alternate!=='string'||
    replacement.alternate.length>voiceQuestionLimit||voiceIntent(replacement.alternate)!=='ask'))return null
  const text=joinDictation('',replacement?rows.map(r=>r===replacement?{text:r.alternate}:r):rows)
  return text.length<=voiceQuestionLimit&&voiceIntent(text)==='ask'?text:null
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
    const segments=result.segments.map(row=>({...row,id:++this.next,review:!!(row.review||result.missed)}))
    if(this.draft||segments.length||result.verifying||(this.option&&now-this.option.at>fresh))this.option=null
    if(!result.missed){
      for(const {id,text,review,alternate} of segments)this.rows.push({id,text,review,alternate,at:now})
    }
    this.rows=retain(this.rows,now)
    // Freeze the bounded suffix for a single explicit correction. Silence
    // may trim the automatic window while the user reads a long sentence.
    // Empty frames cannot refresh the deadline or restore a lost option.
    if(!result.missed&&!this.draft&&!result.verifying&&segments.length&&this.rows.some(r=>r.review))
      this.option={at:now,min:segments.length,rows:this.rows.slice()}
    return {...result,segments}
  }
  claimReview(ids,choice){
    const option=this.option
    const invalid=()=>{throw Error('字幕已变化，请重新说一遍。')}
    if(!option||this.draft||this.time()-option.at>fresh||!Array.isArray(ids)||
      ids.length<option.min||ids.length>option.rows.length)invalid()
    const rows=option.rows.slice(-ids.length)
    if(!rows.every((r,i)=>r.id===ids[i]&&(!i||r.at-rows[i-1].at<=continuousGap)))invalid()
    const text=reviewedCaption(rows,choice)
    if(!text)invalid()
    this.clear()
    return text
  }
  claim(ids){
    const rows=this.rows=retain(this.rows,this.time())
    const tail=Array.isArray(ids)&&ids.length>0&&ids.length<=rows.length?rows.slice(-ids.length):[]
    if(!tail.length||this.draft||!tail.every((r,i)=>!r.review&&r.id===ids[i]))
      throw Error('字幕已变化，请重新说一遍。')
    this.clear()
    return joinDictation('',tail)
  }
}
