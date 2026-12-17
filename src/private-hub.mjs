// Operator-controlled TLS terminates at a separate, trusted reverse proxy.
// This room has no Internet listener, discovery, disk, command or file API.
// Two clients present desktop-signed tickets and relay opaque envelopes.
import {createServer} from 'node:http'
import {WebSocketServer} from 'ws'
import nacl from 'tweetnacl'
import {privateRelay} from './link-wire.mjs'

export const hubPort=43278
const local='127.0.0.1'
const reject=s=>{try{s.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')}catch{s.destroy()}}
const inFlight=512*1024
const bytesPerMinute=12*1024*1024,uploadPerMinute=128*1024*1024

function ticket(label,origin,key,now){
  if(typeof label!=='string'||label.length>190)return
  const hit=/^(host|phone)\.([a-f0-9]{64})\.(\d{13})\.([A-Za-z0-9_-]{86})$/.exec(label)
  if(!hit)return
  const expiry=Number(hit[3])
  if(expiry<=now||expiry>now+62*60000)return
  const sig=Buffer.from(hit[4],'base64url')
  if(sig.length!==64||sig.toString('base64url')!==hit[4])return
  const signed=Buffer.from(origin+'/'+label.slice(0,-87))
  if(!nacl.sign.detached.verify(signed,sig,key))return
  return {role:hit[1],room:hit[2]}
}

export async function openHub({origin,publicId,port=hubPort,now=Date.now}){
  if(!privateRelay(origin)||typeof publicId!=='string'||!/^[a-f0-9]{64}$/.test(publicId)||/^0+$/.test(publicId)||
    port!==hubPort&&port!==0)throw Error('configuration')
  const key=Buffer.from(publicId,'hex'),name=new URL(origin).hostname
  const server=createServer({maxHeaderSize:4096,headersTimeout:5000,requestTimeout:6000},(req,res)=>{
    res.writeHead(404,{'Cache-Control':'no-store','Connection':'close'}).end()
  })
  server.maxConnections=12
  server.setTimeout(7000,s=>s.destroy())
  const ws=new WebSocketServer({noServer:true,maxPayload:262144,clientTracking:false,perMessageDeflate:false})
  const peers=new Map()
  let closed=false,slot=0,handshakes=0,heartbeat
  function pulse(){
    for(const p of peers.values()){
      if(!p.alive){p.socket.terminate();continue}
      if(p.socket.readyState===1){p.alive=false;p.socket.ping()}
    }
  }
  function close(){
    if(closed)return
    closed=true
    clearInterval(heartbeat)
    server.close()
    server.closeAllConnections()
    for(const peer of peers.values())peer.socket.terminate()
    peers.clear()
    ws.close()
  }
  server.on('clientError',(_,s)=>s.destroy())
  server.on('upgrade',(req,s,head)=>{
    try{
      const time=now(),current=Math.floor(time/60000)
      if(current!==slot){slot=current;handshakes=0}
      if(closed||s.remoteAddress!==local||req.url!=='/link'||req.method!=='GET'||++handshakes>60||
        ![name,name+':443',local+':'+server.address().port].includes(req.headers.host)||
        (req.headers.origin!==undefined&&![origin,origin+':443'].includes(req.headers.origin))||
        (req.headers['x-forwarded-proto']!==undefined&&req.headers['x-forwarded-proto']!=='https'))return reject(s)
      const entry=ticket(req.headers['sec-websocket-protocol'],origin,key,time)
      if(!entry||peers.has(entry.role))return reject(s)
      const other=entry.role==='host'?'phone':'host'
      const opposite=peers.get(other)
      if((entry.role==='phone'&&!opposite)||(opposite&&entry.room!==opposite.room))return reject(s)
      ws.handleUpgrade(req,s,head,socket=>{
        const self={...entry,socket,alive:true}
        socket.on('pong',()=>{self.alive=true})
        peers.set(entry.role,self)
        let minute=current,bytes=0,uploads=0,messages=0,tick=time
        socket.on('error',()=>socket.terminate())
        socket.on('close',()=>{
          if(peers.get(entry.role)!==self)return
          peers.delete(entry.role)
          if(entry.role==='host')peers.get('phone')?.socket.close(4000)
        })
        socket.on('message',(data,binary)=>{
          const time=now(),current=Math.floor(time/60000)
          if(time-tick>=1000){tick=time;messages=0}
          if(current!==minute){minute=current;bytes=uploads=0}
          if(entry.role==='phone'&&data.length>20000)uploads+=data.length
          else bytes+=data.length
          if(!binary||data.length<72||++messages>24||bytes>bytesPerMinute||uploads>uploadPerMinute||
            entry.role==='phone'&&data.length>204800)return socket.terminate()
          const dest=peers.get(other)
          if(closed||peers.get(entry.role)!==self||dest?.room!==entry.room||dest.socket.readyState!==1)return
          if(dest.socket.bufferedAmount+data.length>inFlight)return dest.socket.terminate()
          dest.socket.send(data,{binary:true},err=>{if(err)dest.socket.terminate()})
        })
      })
    }catch{s.destroy()}
  })
  await new Promise((resolve,reject)=>{
    server.on('error',()=>{close();reject(Error('unavailable'))})
    server.listen({host:local,port,exclusive:true},resolve)
  })
  heartbeat=setInterval(pulse,20000)
  heartbeat.unref()
  return {port:server.address().port,close}
}
