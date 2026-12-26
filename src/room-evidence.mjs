import {soundClock} from './sound-marks.mjs'

// Short runs of clicks should not push every other event off the call panel.
// Group by timing, never by guessed origin (e.g. a person or their keyboard).
export function soundGroups(rows){
  const short=m=>['tap','key','other'].includes(m.shape)&&m.untilUs-m.atUs<=110000
  const out=[]
  for(let i=0;i<rows.length;){
    const first=rows[i]
    if(!short(first)&&first.shape!=='series'){out.push(first);i++;continue}
    let j=i+1
    while(j<rows.length&&short(rows[j])&&rows[j].atUs-rows[j-1].untilUs<=180000&&
      rows[j].untilUs-first.atUs<=2000000)j++
    if(j-i>=3||first.shape==='series'){
      out.push({atUs:first.atUs,untilUs:rows[j-1].untilUs,shape:'series'})
      i=j
    }else{out.push(first);i++}
  }
  return out
}

// Input is the same short mono 16 kHz clip that will be transcribed locally.
// Keep times and signal shapes for the review only, never samples/identity.
export function roomSounds(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<8044||bytes.length>480044||bytes.length%2)return
  const pcm=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(pcm.getUint32(0)!==0x52494646||pcm.getUint32(8)!==0x57415645||pcm.getUint32(36)!==0x64617461||
     pcm.getUint16(20,true)!==1||pcm.getUint16(22,true)!==1||pcm.getUint32(24,true)!==16000||
     pcm.getUint16(34,true)!==16||pcm.getUint32(40,true)!==bytes.length-44)return
  const frames=(bytes.length-44)/2
  const clock=soundClock(0,Math.round(frames*1e6/16000))
  for(let start=0;start<frames;start+=16000){
    const part=new Float32Array(Math.min(frames-start,16000))
    try{
      for(let i=0;i<part.length;i++)part[i]=pcm.getInt16(44+2*(i+start),true)/32768
      clock.push({at:start/16000,rate:16000,frames:part.length,planes:[part]})
    }finally{part.fill(0)}
  }
  const result=clock.finish(),marks=soundGroups(result.marks),more=result.more
  return {marks:marks.slice(0,10),more:more||marks.length>10}
}

// One-shot selection. Cancel, capture failure and lock all spend it.
export function captionAction(review,acknowledged,request){
  if(!['ask','note'].includes(request))return false
  if(!review)return true
  return acknowledged===true&&(review==='self'||review==='guest'&&request==='note')
}
export const guestLabel='其他发言'
export const roomLimit=12000
export function roomSummary(rows,guest=guestLabel){
  return rows.filter(row=>row.include===true).map(row=>row.guest?
    '['+guest+'] '+row.question.replace(/\s*\n\s*/gu,' '):row.question).join('\n')
}


// Keep original indices, including for identical phrases. Answers, capture
// evidence and unselected alternatives never become a source for grouping.
export function recapMatches(rows,needle){
  const query=needle.trim().toLowerCase()
  const hits=[]
  rows.forEach(({include,question,alternate},index)=>{
    if(!include&&(!query||[question,alternate].some(v=>v?.toLowerCase().includes(query))))hits.push(index)
  })
  return hits
}

// The speaker's own explicit headings are suggestions. A question cannot
// become a decision. The user can change every category before applying it.
export const noteKinds=['decision','todo','question','other']
export function noteGroups(value){
  return value.split(/\r?\n/u).filter(line=>line.trim()).map(text=>{
    const label=text.trim()
    const kind=/^\[/u.test(label)?'other'
      :/[?？]\s*$/u.test(label)||/^(?:疑问|问题|待核对|待确认|待定|未解决|open question|question)[\s，,：:]/iu.test(label)?'question'
      :/^(?:决定|已决定|已确定|决议|decision)[\s，,：:]/iu.test(label)?'decision'
      :/^(?:待办|待办事项|下一步|todo|to-do|action item)[\s，,：:]/iu.test(label)?'todo':'other'
    return {kind,text}
  })
}

export function renderGroups(plan,labels){
  return noteKinds.map(kind=>{
    const lines=plan.filter(row=>row.kind===kind).map(row=>row.text)
    return lines.length?[labels[kind],...lines].join('\n'):''
  }).filter(Boolean).join('\n\n')
}

// Opt-in side channel for an existing capture. A two-second accumulator
// retains statistics only. It cannot open a source or emit captions.
export class CallMarks {
  constructor(firstFrame=0){
    this.firstFrame=firstFrame
    this.blocks=0
    this.recent=[]
    this.closed=false
  }
  push(block){
    if(this.closed)return
    if(!(block instanceof Float32Array)||block.length!==320)throw Error('Invalid call frame')
    const index=this.blocks%100
    this.clock??=soundClock(0,2000000)
    this.clock.push({at:index*.02,rate:16000,frames:320,planes:[block]})
    this.blocks++
    if(index!==99)return
    const start=(this.firstFrame+this.blocks-100)*20000
    const result=this.clock.finish()
    this.clock=null
    for(const m of result.marks){
      const last=this.recent.at(-1)
      const atUs=m.atUs+start,untilUs=m.untilUs+start
      if(last&&last.untilUs===atUs){
        last.untilUs=untilUs
        if(last.shape!==m.shape)last.shape='other'
      }else this.recent.push({atUs,untilUs,shape:m.shape})
    }
    this.recent=soundGroups(this.recent.filter(m=>m.untilUs>=start-28000000)).slice(-10)
    return this.recent.map(m=>({...m}))
  }
  close(){
    this.clock=null
    this.recent=[]
    this.closed=true
  }
}
