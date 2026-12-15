// Exploratory local calibration with no microphone, training or stored PCM.
// Every source below is a generated proxy. Results cannot measure human
// speaker attribution, real recognition quality or field false alarm rates.
import {performance} from 'node:perf_hooks'
import {pathToFileURL} from 'node:url'
import {soundClock} from '../src/sound-marks.mjs'

const expected={knock:'tap',keys:'key',chime:'tone',wind:'low',paper:'rustle',coughLike:'burst'}
const cases=[...Object.keys(expected),'mixed','footstep','door','playback','drift','silence']
function seeded(seed) {
  let x=(seed+271)|0
  return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/2**32}
}
export function fixture(source,run,room) {
  const rate=[16000,22050,48000][run%3]
  const random=seeded(41771*run+cases.indexOf(source)*19239+774)
  const seconds=1.2,start=.135+.085*random(),hz=440+random()*1150
  const length={knock:.11,keys:.06,chime:.34,wind:.73,paper:.48,coughLike:.31,mixed:.41,footstep:.18,door:.32,playback:.62}[source]
  const gain=[.034,.12,.26,.5][run%4],freq=250+random()*620
  const samples=new Float32Array(Math.ceil(seconds*rate)),delay=Math.floor(rate*(.027+.036*random()))
  const tau=2*Math.PI
  let one=0,two=0,prior=0
  for(let i=0;i<samples.length;i++){
    const t=i/rate-start,n=random()*2-1
    let value=0
    if(t>=0&&t<length){
      const soft=Math.min(1,t*70,(length-t)*45)
      one+=Math.min(1,14000/rate)*(n-one)
      two+=Math.min(1,6400/rate)*(one-two)
      switch(source){
        case 'knock':value=(Math.sin(t*tau*freq)+.15*one)*Math.exp(-t*30);break
        case 'keys':value=(.67*n+.33*Math.sin(t*tau*3900))*Math.exp(-t*60);break
        case 'chime':value=Math.sin(t*tau*hz)*soft;break
        case 'wind':value=(Math.sin(t*tau*(63+t*78))+.012*one)*soft*(.65+.27*Math.sin(t*44));break
        case 'paper':value=n*soft*(.65+.25*Math.sin(t*68));break
        case 'coughLike':value=two*soft*(1+.44*Math.cos(t*62));break
        case 'mixed':value=(.62*Math.sin(t*tau*hz)+.45*n)*soft;break
        case 'footstep':value=Math.sin(t*tau*(72+t*100))*Math.exp(-t*12);break
        case 'door':value=(2*two+Math.cos(t*tau*133))*Math.exp(-t*14);break
        case 'playback':value=soft*(Math.sin(t*tau*(131+t*93))+.25*Math.sin(t*tau*620));break
      }
    }
    if(source==='drift')value=.04+.01*Math.sin(i*tau/rate)
    const noise=source==='silence'?0:(random()-.5)*.003
    const mic=run%2===1?prior*.38+value*.62:value
    prior=mic
    samples[i]=gain*mic+noise+((room&&i>=delay)?samples[i-delay]*.38:0)
  }
  return {rate,samples,seconds,start,length}
}
function percentile(a,n) {
  return !a.length?null:+a.sort((a,b)=>a-b)[Math.ceil(n*a.length)-1].toFixed(3)
}
export function bench(trials=24,firstTrial=0) {
  const label='generated-only'
  const results=[]
  for(const room of [0,1])for(const source of cases){
    const counts={},timing=[],begins=[],ends=[]
    let seconds=0,absent=0,extras=0,events=0
    for(let trial=0;trial<trials;trial++){
      const x=fixture(source,trial+firstTrial,room),clock=soundClock(0,x.seconds*1e6)
      seconds+=x.seconds
      const then=performance.now()
      for(let base=0;base<x.samples.length;base+=1024){
        const s=x.samples.subarray(base,base+1024)
        clock.push({at:base/x.rate,frames:s.length,rate:x.rate,planes:[s]})
      }
      const {marks}=clock.finish()
      x.samples.fill(0)
      timing.push(performance.now()-then)
      events+=marks.length
      extras+=Math.max(0,marks.length-1)
      if(!marks.length){absent++;continue}
      const first=marks[0]
      counts[first.shape]=(counts[first.shape]||0)+1
      if(x.length){
        begins.push(Math.abs(first.atUs/1000-x.start*1000))
        ends.push(Math.abs(first.untilUs/1000-(x.start+x.length)*1000))
      }
    }
    results.push({room:room?'delayed':'dry',source,expected:expected[source]??null,trials,
      seconds:+seconds.toFixed(2),counts,absent,extras,events,
      headP95ms:percentile(begins,.95),tailP95ms:percentile(ends,.95),
      processP95ms:percentile(timing,.95)})
  }
  return {label,firstTrial,results}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(bench(),null,2))
