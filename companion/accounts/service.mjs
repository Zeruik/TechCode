import {createRemoteJWKSet,jwtVerify} from 'jose'
import {encode,seal} from './box.mjs'

const headers = {
  'cache-control':'private, no-store',
  'content-security-policy':"default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'x-content-type-options':'nosniff','referrer-policy':'no-referrer'
}
const result = (code,body=null,type='text/plain; charset=utf-8') => new Response(body,{status:code,headers:{...headers,'content-type':type}})
const json = value => result(200,JSON.stringify(value),'application/json')
let cached
function keyset(url) {
  if (cached?.url!==url) cached={url,keys:createRemoteJWKSet(new URL(url))}
  return cached.keys
}
async function identity(req,env,admin,keys,lookup) {
  const issuer=env.ACCESS_ISSUER
  const jwt=req.headers.get('Cf-Access-Jwt-Assertion')
  if(!jwt || jwt.length>8192) throw Error()
  const {payload:p}=await jwtVerify(jwt,keys(issuer+'/cdn-cgi/access/certs'),{
    algorithms:['RS256'],issuer,audience:admin?env.ADMIN_AUD:env.USER_AUD,
    requiredClaims:['exp','iat','sub','email'],maxTokenAge:admin?'10m':'1h'
  })
  if(p.type!=='app'||!p.sub||typeof p.email!=='string'||!p.email.includes('@')||p.email.length>254) throw Error()
  if(admin) {
    if(p.email.toLowerCase()!==env.OWNER_EMAIL.toLowerCase()) throw Error()
    const r=await lookup(issuer+'/cdn-cgi/access/get-identity',{
      headers:{Cookie:'CF_Authorization='+jwt},redirect:'error',signal:AbortSignal.timeout(5000)
    })
    if(!r.ok) throw Error()
    const info=await r.json()
    if(info.idp?.id!==env.OTP_IDP_ID||info.email?.toLowerCase()!==p.email.toLowerCase()||info.user_uuid!==p.sub) throw Error()
  }
  return p
}
const valid = env => /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_ISSUER)
  && env.ADMIN_AUD && env.USER_AUD && env.ADMIN_AUD!==env.USER_AUD && env.OTP_IDP_ID
  && env.OWNER_EMAIL && env.OWNER_PUBLIC && atob(env.OWNER_PUBLIC).length===32
  && env.INDEX_SECRET?.length>=32 && /^https:\/\/[a-z0-9.-]+$/.test(env.ORIGIN)
async function index(env,sub) {
  const enc=new TextEncoder()
  const key=await crypto.subtle.importKey('raw',enc.encode(env.INDEX_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  return encode(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(sub))))
}
async function profile(req){
  if(req.headers.get('content-type')!=='application/json'||!req.body) throw Error()
  const reader=req.body.getReader(), buf=new Uint8Array(2048)
  let n=0
  while(true){
    const {done,value}=await reader.read()
    if(done)break
    if(n+value.length>buf.length){await reader.cancel();throw Error()}
    buf.set(value,n);n+=value.length
  }
  const data=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(buf.subarray(0,n)))
  if(data.consent!=='v1'||typeof data.nickname!=='string'||!data.nickname.trim()||data.nickname.length>40
     ||typeof data.address!=='string'||data.address.length>30||/[\x00-\x1f]/.test(data.nickname+data.address)
     ||Object.keys(data).some(k=>!['nickname','address','consent'].includes(k)))throw Error()
  return {nickname:data.nickname.trim(),address:data.address.trim(),consent:'v1'}
}
export async function serve(req,env,store,assets,keys=keyset,lookup=fetch){
  const {origin,pathname:path,search}=new URL(req.url)
  const get=req.method==='GET'
  if(get && path==='/' && assets[path]){
    let ready=false
    try{ready=valid(env)&&origin===env.ORIGIN}catch{}
    const [html,type]=assets[path]
    return result(200,ready?html:html.replace(/<a class="primary" href="\/me">[\s\S]*?<\/section>/,
      '<p role="status">账号服务准备中，暂不收集资料。手机接力可直接在桌面端扫码使用。</p></section>'),type)
  }
  if(get && Object.hasOwn(assets,path))return result(200,...assets[path])
  try{ if(!valid(env)||origin!==env.ORIGIN)return result(503,'账号服务尚未开放，手机接力和桌面使用不受影响。') }
  catch{return result(503)}
  const admin=path==='/admin'||path==='/admin/export'
  if(!admin&&path!=='/me'&&path!=='/me/profile')return result(404)
  if(!get&&(req.headers.get('origin')!==origin||req.headers.get('x-techcode-action')!=='profile'))return result(403)
  let user
  try{user=await identity(req,env,admin,keys,lookup)}catch{return result(403,'身份验证失败或已过期，请重新登录。')}
  if(get&&(path==='/me'||path==='/admin'))return result(200,...assets['/'])
  if(admin){
    if(!get||!/^(\?after=\d{1,15})?$/.test(search))return result(400)
    return json(await store().list(Number(search.slice(7))||0))
  }
  if(search)return result(400)
  const id=await index(env,user.sub)
  if(get)return json({saved:await store().exists(id),email:user.email})
  if(req.method==='DELETE'){await store().remove(id);return result(204)}
  if(req.method!=='PUT')return result(405)
  let data
  try{data=await profile(req)}catch{return result(400,'请检查资料长度和保存授权。')}
  const sealed=seal({...data,email:user.email,at:new Date().toISOString()},env.OWNER_PUBLIC)
  await store().save(id,sealed)
  return result(204)
}
