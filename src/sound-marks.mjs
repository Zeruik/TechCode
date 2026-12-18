// Offline acoustic landmarks in an explicitly selected interval. Keep only
// 10 ms window statistics. No transcript, speaker attribution or command path.
// Floating timestamps computed at+i/rate may give the same sample
// different sides of an exact 10 ms boundary in two decoder packets.
// Snap only arithmetic round-off (at most several machine ULPs).
// Do not round real sub-microsecond timestamp offsets.
function timeUs(seconds) {
  const t=seconds*1e6,whole=Math.round(t)
  return Math.abs(whole-t)<=Number.EPSILON*Math.max(1,Math.abs(t))*4?whole:t
}
const step=10000
const cap=120
const invalid=()=>{throw Error('Invalid audio interval')}
const kinds=['tap','key','tone','low','rustle','burst','other']
const time=n=>Number.isSafeInteger(n)&&n>=0
const valid=(a,b)=>time(a)&&time(b)&&b-a>=250000&&b-a<=60000000

// Rebuild the worker result from an allowlist. Neither text nor audio can
// cross this boundary, including on malformed or unexpected worker replies.
export function observations(result,startUs,endUs) {
  if(!valid(startUs,endUs)||!Array.isArray(result?.marks)||result.marks.length>cap||
     typeof result.more!=='boolean'||result.more&&result.marks.length!==cap)invalid()
  let prev=startUs
  const marks=result.marks.map(m=>{
    if(!time(m?.atUs)||!time(m.untilUs)||m.atUs<prev||m.untilUs<=m.atUs||
       m.untilUs>endUs||!kinds.includes(m.shape))invalid()
    prev=m.untilUs
    return {atUs:m.atUs,untilUs:m.untilUs,shape:m.shape}
  })
  return {marks,more:result.more}
}

// The labels describe timbre/envelope, not the cause of the event. Similar
// sounds overlap. Prefer an unclassified mark to a confident attribution.
function shape(rows) {
  const length=rows.length
  let crossings=0,irregular=0,power=0,attack=0
  for(let i=0;i<length;++i){
    const {energy,changes,jitter}=rows[i]
    power+=energy
    if(i<4)attack+=energy
    crossings+=energy*changes
    irregular+=energy*jitter
  }
  const hz=crossings/power
  // A resonating impact can also have a stable pitch. Test decay first,
  // even when a soft echo stretches the detection window.
  if(length<=30&&attack/power>.52) {
    if(hz>=180&&hz<=1650&&irregular/power<.42)return 'tap'
    if(hz>=2450)return 'key'
    return 'other'
  }
  if(length>=10&&hz>=320&&hz<=3200&&irregular/power<.16)return 'tone'
  if(length>=20&&hz<195)return 'low'
  if(length>=17&&hz>2450)return 'rustle'
  if(length>=13&&length<=55&&hz>=450&&hz<=1850&&irregular/power>.33)return 'burst'
  return 'other'
}

export function soundClock(startUs,endUs) {
  if(!valid(startUs,endUs))invalid()
  const count=Math.ceil((endUs-startUs)/step)
  let sampleRate,channels,previousEnd,packets=0,closed=false
  const bins=Array.from({length:count},()=>({energy:0,changes:0,jitter:0}))
  // Work on at most one window per channel at a time. Opposite-polarity
  // stereo must not cancel itself into apparent silence.
  let lanes
  function push({at,rate,frames,planes}) {
    if(closed||++packets>8500||!Number.isFinite(at)||!Number.isInteger(rate)||rate<8000||rate>96000||
       !Number.isInteger(frames)||frames<1||frames>rate*2||!Array.isArray(planes)||
       ![1,2].includes(planes.length)||planes.some(p=>!(p instanceof Float32Array)||p.length!==frames))invalid()
    if(!lanes) {
      sampleRate=rate;channels=planes.length
      lanes=planes.map(()=>({bin:-1,last:0}))
    }
    const finish=at+frames/rate
    if(rate!==sampleRate||channels!==planes.length||
       previousEnd!=null&&(Math.abs(at-previousEnd)>.035||at<previousEnd-.003||finish<=previousEnd)||
       previousEnd==null&&at>startUs/1e6+.04)invalid()
    previousEnd=finish
    for(let channel=0;channel<planes.length;channel++) {
      const lane=lanes[channel],values=planes[channel]
      for(let i=0;i<frames;i++) {
        const t=timeUs(at+i/rate)
        if(t<startUs||t>=endUs)continue
        const index=Math.floor((t-startUs)/step)
        const x=values[i]
        if(!Number.isFinite(x)||Math.abs(x)>8)invalid()
        if(index!==lane.bin)Object.assign(lane,{bin:index,n:0,cross:0,peak:0,last:x,sum:0,offset:0,variation:0,gap:0,span:0})
        lane.n++
        lane.sum+=x*x
        lane.offset+=x
        lane.gap++
        // Avoid counting every ripple around zero as a new cycle.
        lane.peak=Math.max(lane.peak,Math.abs(x))
        if(Math.abs(x)>.12*lane.peak&&(x>=0)!==(lane.last>=0)) {
          lane.last=x
          if(lane.span>0)lane.variation+=Math.abs(lane.span-lane.gap)
          lane.span=lane.gap;lane.gap=0;lane.cross++
        }
        const until=Math.min(endUs,startUs+(index+1)*step)
        if(i+1===frames||timeUs(at+(i+1)/rate)>=until){
          const duration=until-(startUs+index*step)
          const b=bins[index],ac=lane.sum-lane.offset*lane.offset/lane.n
          const energy=ac/Math.max(1,rate*duration/1e6)
          if(energy>b.energy) {
            b.energy=energy
            b.changes=lane.cross*rate/(2*lane.n)
            b.jitter=lane.variation/lane.n
          }
        }
      }
    }
  }
  function finish() {
    if(closed||!packets||previousEnd<endUs/1e6-.04)invalid()
    closed=true
    lanes=null
    const levels=bins.map(b=>Math.sqrt(b.energy))
    const floor=[...levels].sort((a,b)=>a-b)[Math.floor(count/5)]
    const threshold=Math.min(.02,Math.max(.005,floor*3.2))
    const marks=[]
    let first=-1,last=-1,more=false
    for(let i=0;i<count+4;i++){
      if(i<count&&levels[i]>threshold*(first<0?1:.55)) {
        if(first<0)first=i
        last=i
      }else if(first>=0&&i-last>=4){
        if(last>first||levels[first]>threshold*2) {
          if(marks.length===cap){more=true;break}
          const rows=bins.slice(first,last+1)
          marks.push({atUs:startUs+step*first,untilUs:Math.min(endUs,startUs+step*(last+1)),shape:shape(rows)})
        }
        first=last=-1
      }
    }
    return observations({marks,more},startUs,endUs)
  }
  return {push,finish}
}
