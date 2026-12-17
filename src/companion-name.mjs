import {randomInt} from 'node:crypto'
import WebSocket from 'ws'
import {endpoint,random,hex} from '../companion/channel.mjs'

// The name only locates a short-lived mailbox. It cannot authorize a session.
// Once a mailbox has opened, never register it a second time. A connection
// reset before registration gets one retry within the original QR lifetime.
export function endName(s){
  clearTimeout(s.nameTimer);s.nameTimer=null
  const ws=s.knock
  s.knock=null;s.nameRequest=null;s.pin=null;s.offer=null;s.name=null
  if(ws){try{ws.close()}catch{}}
}
const transient=new Set(['ECONNRESET','ETIMEDOUT','ENETUNREACH','EHOSTUNREACH','EAI_AGAIN'])
export function openName(host,s,name,invite,again=false){
  const path='/pair/'+name
  const ws=s.knock=new WebSocket(s.origin.replace(/^http/,'ws')+path,
    s.signer.ticket(s.origin+path,s.room,'host',s.end),{maxPayload:2048,perMessageDeflate:false,handshakeTimeout:17000})
  const active=()=>ws===s.knock&&host.active(s)&&!s.channel&&!s.confirmed
  const fail=()=>{if(active()){s.nameError='unavailable';endName(s)}}
  let opened=false
  ws.on('error',e=>{
    const mayRetry=transient.has(e.code)||e.message==='Opening handshake has timed out'
    if(!active()||opened||again||!mayRetry||s.end-Date.now()<20000)return fail()
    endName(s)
    const timer=s.nameTimer=setTimeout(()=>{
      if(s.nameTimer!==timer||s.knock||!host.active(s)||s.channel||s.confirmed)return
      s.nameTimer=null
      try{openName(host,s,name,invite,true)}
      catch{s.nameError='unavailable';endName(s)}
    },850)
    timer.unref?.()
  })
  ws.on('close',fail)
  ws.on('open',()=>{opened=true;if(active())s.name=name})
  ws.on('message',(frame,binary)=>{
    if(!active())return
    try{
      if(!binary||s.nameRequest)throw Error()
      if(!s.offer){
        if(frame.length!==32)throw Error()
        s.offer=endpoint().connect(hex(frame),'pair:'+name,'host')
        s.nameRequest=random()
        host.notify?.()
        return
      }
      const {pin}=s.offer.open(frame)
      if(!s.pin||pin!==s.pin)throw Error()
      const reply=s.offer.seal({invite})
      ws.send(reply)
      endName(s)
    }catch{fail()}
  })
}
export function decideName(host,s,id,allowed){
  if(!host.active(s)||!s.nameRequest||s.nameRequest!==id||s.channel||s.knock?.readyState!==1)
    throw Error('这次申请已结束，请重新配对。')
  if(!allowed){
    endName(s)
    s.nameError='declined'
  }
  else{
    s.nameRequest=null
    s.pin=String(randomInt(100000000)).padStart(8,'0')
    s.knock.send(s.offer.seal({op:'enter'}))
  }
  return host.status()
}
