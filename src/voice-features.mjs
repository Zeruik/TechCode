// Offline Zipformer CTC input: 16 kHz mono, 25 ms Povey windows, 10 ms hop.
// Mel power triangles 20–7600 Hz, no dither, reflect both edges. This
// module is never imported by the renderer and accepts no paths or URLs.
const n=512
const reverse=Array.from({length:n},(_,i)=>parseInt(i.toString(2).padStart(9,'0').split('').reverse().join(''),2))
const cos=Float64Array.from({length:n/2},(_,i)=>Math.cos(i*2*Math.PI/n))
const sin=Float64Array.from({length:n/2},(_,i)=>Math.sin(i*2*Math.PI/n))
const window=Float64Array.from({length:400},(_,i)=>(.5-.5*Math.cos(i*2*Math.PI/399))**.85)
const mel=x=>Math.log1p(x/700)
const kernels=Array.from({length:80},(_,i)=>{
  const filters=[]
  for(let b=1;b<n/2;b++){
    const m=81*(mel(16000*b/n)-mel(20))/(mel(7600)-mel(20))
    const weight=1-Math.abs(m-i-1)
    if(weight>0)filters.push([b,weight])
  }
  return filters
})
function transform(x,y){
  for(let size=2;size<=n;size*=2){
    const half=size/2
    for(let base=0;base<n;base+=size)for(let k=0;k<half;k++){
      const top=base+k,bot=top+half,angle=k*n/size
      const a=cos[angle]*x[bot]+sin[angle]*y[bot],b=cos[angle]*y[bot]-sin[angle]*x[bot]
      x[bot]=x[top]-a;y[bot]=y[top]-b
      x[top]+=a;y[top]+=b
    }
  }
  for(let b=0;b<n/2;b++)x[b]=x[b]*x[b]+y[b]*y[b]
}
export function fbank(pcm){
  const frames=Math.floor((pcm.length+80)/160)
  if(!(pcm instanceof Int16Array)||frames<25||frames>950)throw Error('duration')
  const frames80=new Float32Array(frames*80)
  const x=new Float64Array(n),y=new Float64Array(n),v=new Float64Array(400)
  for(let f=0;f<frames;f++){
    const start=f*160-120
    x.fill(0);y.fill(0)
    let mean=0
    for(let t=0;t<v.length;t++){
      const k=t+start
      v[t]=pcm[k<0?-k-1:k>=pcm.length?pcm.length*2-k-1:k]/32768
      mean+=v[t]
    }
    mean/=400
    for(let i=0;i<400;i++)x[reverse[i]]=(v[i]-mean-.97*(v[i?i-1:0]-mean))*window[i]
    transform(x,y)
    for(let m=0;m<80;m++){
      let total=0
      for(const [k,a] of kernels[m])total+=x[k]*a
      frames80[f*80+m]=Math.log(Math.max(1.1920928955078125e-7,total))
    }
  }
  x.fill(0);y.fill(0);v.fill(0)
  return frames80
}
// Invert the printable byte ranges used by the icefall BBPE vocabulary.
// Reference: github.com/k2-fsa/icefall/blob/master/icefall/byte_utils.py
// A missing symbol or an incomplete sequence cannot verify a sentence.
export function readTokens(txt){
  const table=txt.trim().split(/\r?\n/).map(row=>row.split(' ')[0])
  const byte=c=>{
    const n=c.codePointAt(0)
    if(n===9601)return 32
    if(n<128)return n
    if(n>=256&&n<288)return n-256
    return n-(n>=384?167:n>=330?166:n>=321?165:n>=308?163:161)
  }
  if(table.length!==1000)throw Error('vocabulary')
  return ids=>{
    if(!ids.length||ids.some(i=>!Number.isInteger(i)||i<3||i>=table.length))return ''
    const chars=Uint8Array.from(ids.flatMap(i=>[...table[i]].map(byte)))
    try{return new TextDecoder('utf-8',{fatal:true}).decode(chars).replace(/\s/g,'')}
    catch{return ''}
    finally{chars.fill(0)}
  }
}
