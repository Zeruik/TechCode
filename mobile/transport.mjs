import {endpoint,random} from './channel.mjs'

// Never open a QR as a URL. Read just our exact native format and the
// pre-2.9.1 desktop QR. No links, headers or raw transport errors reach logs.
const workers=/^(?:techcode:\/\/pair\/|https:\/\/)([a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.workers\.dev)\/#(phone\.([0-9a-f]{64})\.(\d{13})\.[A-Za-z0-9_-]{86})\.([0-9a-f]{64})$/
const renew=/^phone\.([0-9a-f]{64})\.(\d{13})\.[A-Za-z0-9_-]{86}$/
export function parseQR(raw,now=Date.now()){
  const match=typeof raw==='string'&&raw.length<600&&workers.exec(raw)
  if(!match)throw Error('二维码无效')
  const [,host,ticket,room,until,peer]=match
  const cutoff=Number(until)-(raw.startsWith('https:')?480*60000:0)
  if(cutoff<=now||cutoff>now+150000)throw Error('二维码已过期，请检查系统时间')
  return {host,ticket,room,peer,cutoff,expires:Number(until)}
}
export function session({host,ticket,room,peer,cutoff,expires},{onState,onPaired},Socket){
  const channel=endpoint().connect(peer,room,'phone')
  const inflight=new Map()
  let ws,retry,ack=false,verified=false,ended=false,last=0,delay=1200,confirming=false
  function send(obj){
    if(ws?.readyState!==1)throw Error('连接中断')
    const bytes=channel.seal(obj)
    if(bytes.length>20000)throw Error('发送内容过长')
    ws.send(bytes.buffer)
  }
  function drop(){
    clearTimeout(retry)
    ack=false
    if(ws){
      const old=ws;ws=null
      old.onclose=old.onopen=old.onerror=old.onmessage=null
      try{old.close()}catch{}
    }
    for(const job of inflight.values()){
      clearTimeout(job.timer);job.reject(Error('未收到回执，请核对任务'))
    }
    inflight.clear()
  }
  function close(){
    if(ended)return
    ended=true
    if(verified||confirming){try{send({op:'disconnect'})}catch{}}
    clearInterval(pulse);drop()
    onState('closed')
  }
  function lost(){
    if(ended)return
    drop()
    if(Date.now()>=(verified?expires:cutoff))return close()
    onState('offline')
    retry=setTimeout(open,delay)
    delay=Math.min(8000,Math.round(delay*1.5))
  }
  function receive(bytes){
    let result
    try{result=channel.open(new Uint8Array(bytes))}catch{return}
    last=Date.now()
    if(result.paired===false){
      if(verified)return close()
      if(!confirming)onState('verify',channel.code)
      confirming=true;return
    }
    if(result.paired===true){
      if(!verified&&Date.now()>cutoff)return close()
      if(result.ticket!=null){
        const m=renew.exec(result.ticket)
        if(!m||m[1]!==room||Number(m[2])<=last||Number(m[2])>last+65*60000)return close()
        ticket=result.ticket;expires=Number(m[2])
      }
      if(!ack){
        verified=ack=true;delay=1200;onState('online');onPaired()
      }
      return
    }
    const job=ack&&inflight.get(result.request)
    if(!job)return
    clearTimeout(job.timer);inflight.delete(result.request)
    if(result.error)job.reject(Error('授权或内容已变化，请重新核对'))
    else job.resolve(result.data)
  }
  function open(){
    if(ended||ws)return
    if(Date.now()>=(verified?expires:cutoff))return close()
    last=Date.now()
    try{
      const socket=ws=new Socket('wss://'+host+'/link',[ticket])
      socket.binaryType='arraybuffer'
      socket.onopen=()=>{if(socket===ws)try{send({op:'hello'})}catch{lost()}}
      socket.onmessage=e=>{if(socket===ws)receive(e.data)}
      socket.onerror=socket.onclose=()=>{if(socket===ws)lost()}
    }catch{lost()}
  }
  const pulse=setInterval(()=>{
    if(!verified&&Date.now()>=cutoff)return close()
    if(!ws)return
    if(Date.now()-last>22000)return lost()
    if(ws.readyState===1)try{send({op:'hello'})}catch{lost()}
  },5000)
  onState('connecting');open()
  return {close,request(op,args={}){
    return new Promise((resolve,reject)=>{
      if(!ack||ended||inflight.size>=12)return reject(Error('连接尚未就绪'))
      const request=random().slice(0,32)
      const timer=setTimeout(()=>{inflight.delete(request);reject(Error('未收到回执，请先核对电脑上的任务'))},20000)
      inflight.set(request,{resolve,reject,timer})
      try{send({...args,v:1,op,request})}
      catch(error){clearTimeout(timer);inflight.delete(request);reject(error)}
    })
  }}
}
