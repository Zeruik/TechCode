import {soundClock} from './sound-marks.mjs'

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
  const {marks,more}=clock.finish()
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
