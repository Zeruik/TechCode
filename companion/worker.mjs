import {DurableObject} from 'cloudflare:workers'
import {page,client,manifest,license,icon,small,large,mask,apple,sw} from './generated.mjs'

const fail=status=>new Response(null,{status})
export default {
  async fetch(req,env,ctx){
    const url=new URL(req.url)
    if((req.method!=='GET'&&req.method!=='HEAD')||url.search)return fail(400)
    if(url.pathname==='/link'){
      if(req.method!=='GET'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return fail(426)
      const origin=req.headers.get('Origin')
      if(origin&&origin!==url.origin)return fail(403)
      // Route and role are not URL parameters. No credential or chat is logged.
      const [,role,id,end,sig]=/^(host|phone)\.([0-9a-f]{64})\.(\d{13})\.([\w-]{86})$/.exec(req.headers.get('Sec-WebSocket-Protocol'))||[]
      if(!role||role==='host'&&origin||role==='phone'&&!origin||Number(end)<=Date.now()||
         Number(end)>Date.now()+9*3600000||!/^[0-9a-f]{64}$/.test(env.HOST_PUBLIC_ID))return fail(403)
      const publicKey=Uint8Array.from(env.HOST_PUBLIC_ID.match(/../g),v=>parseInt(v,16))
      const key=await crypto.subtle.importKey('raw',publicKey,'Ed25519',false,['verify'])
      const signature=Uint8Array.from(atob(sig.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
      const label=new TextEncoder().encode(url.origin+'/'+role+'.'+id+'.'+end)
      if(!await crypto.subtle.verify('Ed25519',key,signature,label))return fail(403)
      return ctx.exports.Link.getByName(id).fetch(req)
    }
    const asset=new Map([['/',['text/html',page]],['/client.js',['text/javascript',client]],
      ['/apple-touch-icon.png',['image/png',apple]],['/icon-192.png',['image/png',small]],
      ['/icon-512.png',['image/png',large]],['/maskable.png',['image/png',mask]],['/sw.js',['text/javascript',sw]],
      ['/app.webmanifest',['application/manifest+json',manifest]],['/notice',['text/plain',license]],['/icon.png',['image/png',icon]]]).get(url.pathname)
    if(!asset)return fail(404)
    return new Response(req.method==='HEAD'?null:asset[0]==='image/png'?Uint8Array.from(atob(asset[1]),c=>c.charCodeAt(0)):asset[1],{headers:{
      'Content-Type':asset[0]==='image/png'?asset[0]:asset[0]+'; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
      'Permissions-Policy':'camera=(),microphone=(),geolocation=()','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self' "+url.origin.replace(/^http/,'ws')+"; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    }})
  }
}
export class Link extends DurableObject{
  fetch(req){
    const protocol=req.headers.get('Sec-WebSocket-Protocol')
    const role=protocol.split('.')[0]
    if(role==='phone'&&!this.ctx.getWebSockets('host').length)return fail(409)
    if(this.ctx.getWebSockets(role).length)return fail(409)
    const pair=new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1],[role])
    pair[1].serializeAttachment({role,expires:Number(protocol.split('.')[2]),at:Date.now(),count:0})
    return new Response(null,{status:101,webSocket:pair[0],headers:{'Sec-WebSocket-Protocol':protocol}})
  }
  webSocketMessage(ws,data){
    if(!(data instanceof ArrayBuffer)||data.byteLength<72||data.byteLength>262144)return ws.close(1008,'Invalid frame')
    const a=ws.deserializeAttachment()
    if(Date.now()>=a.expires)return ws.close(1008,'Expired')
    if(Date.now()-a.at>=1000){a.at=Date.now();a.count=0}
    if(++a.count>24)return ws.close(1008,'Slow down')
    ws.serializeAttachment(a)
    const peers=this.ctx.getWebSockets(a.role==='phone'?'host':'phone').filter(p=>p.readyState===1)
    if(a.role==='phone'&&!peers.length)return ws.close(4000,'Host offline')
    for(const peer of peers)peer.send(data)
  }
  webSocketClose(ws){
    if(ws.deserializeAttachment().role==='host')for(const p of this.ctx.getWebSockets('phone'))p.close(4000,'Host offline')
  }
  webSocketError(ws){this.webSocketClose(ws);ws.close(1011,'Connection error')}
}
