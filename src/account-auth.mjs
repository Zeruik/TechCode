import https from 'node:https'
import http from 'node:http'
import {randomBytes,createHash} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'

export const denied='账号授权未完成或已过期，请检查授权范围和网络。'
export const badClient='请填写此平台的 OAuth 客户端信息。'
export const accountFailure='账号请求失败，请检查网络和授权。'
export const ghapi='https://api.github.com/'
export const gmail='https://gmail.googleapis.com/gmail/v1/users/me/'
const ghdevice='https://github.com/login/device/code',ghtoken='https://github.com/login/oauth/access_token'
const googleToken='https://oauth2.googleapis.com/token'
export const mailScope='https://www.googleapis.com/auth/gmail.metadata'
const bearer=t=>typeof t==='string'&&/^[a-zA-Z0-9._~+/=-]{16,4096}$/.test(t)
export const validLogin=x=>typeof x==='string'&&/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(x)
const typed=(x,pattern)=>typeof x==='string'&&pattern.test(x)
export const ghID=x=>typed(x,/^(?:[0-9a-f]{20}|Ov23li[A-Za-z0-9]{12,30})$/)
export function googleID(id,secret){
  return typed(id,/^\d{4,30}-[a-z\d]{20,64}\.apps\.googleusercontent\.com$/)&&(!secret||typed(secret,/^GOCSPX-[\w-]{12,80}$/))
}
const allowed=url=>[ghdevice,ghtoken,googleToken,ghapi+'user',gmail+'profile?fields=emailAddress',gmail+'labels/INBOX?fields=messagesTotal,messagesUnread'].includes(url)||
  /^https:\/\/api\.github\.com\/(?:users\/[\w-]{1,39}\/repos\?type=owner&sort=updated&per_page=12|repos\/[\w-]{1,39}\/[\w.-]{1,100}\/issues\?state=open&per_page=12)$/.test(url)
// Fixed endpoints, no redirects, inherited API headers, cookies or local data.
export async function json(url,{body,token,signal}={}){
  const post=[ghdevice,ghtoken,googleToken].includes(url)
  if(!allowed(url)||post!==!!body||token&&(!bearer(token)||post||url!==ghapi+'user'&&!url.startsWith(gmail)))throw Error(accountFailure)
  const data=post?new URLSearchParams(body).toString():null
  const headers={'User-Agent':'TechCode','Accept':'application/json'}
  if(data){headers['Content-Type']='application/x-www-form-urlencoded';headers['Content-Length']=Buffer.byteLength(data)}
  if(token)headers.Authorization='Bearer '+token
  const timeout=AbortSignal.timeout(30000)
  try{
    const res=await new Promise((resolve,reject)=>{
      const req=https.request(new URL(url),{headers,agent:false,method:post?'POST':'GET',signal:signal?AbortSignal.any([signal,timeout]):timeout},resolve)
      req.on('error',reject);req.end(data)
    })
    if(res.statusCode!==200){res.destroy();throw Error()}
    let n=0;const chunks=[]
    for await(const b of res){n+=b.length;if(n>2*1024*1024)throw Error();chunks.push(b)}
    return JSON.parse(Buffer.concat(chunks).toString())
  }catch{throw Error(accountFailure)}
}
export async function githubDevice(client,signal,request=json){
  if(!ghID(client))throw Error(badClient)
  const d=await request(ghdevice,{signal,body:{client_id:client,scope:'read:user'}})
  if(!typed(d.device_code,/^[\w-]{32,100}$/)||!typed(d.user_code,/^[A-Z0-9]{4}-[A-Z0-9]{4}$/)||
    !Number.isInteger(d.interval)||d.interval<1||d.interval>60||!Number.isInteger(d.expires_in)||d.expires_in<10||d.expires_in>1800||
    d.verification_uri!=='https://github.com/login/device')throw Error(denied)
  return {client,device:d.device_code,user:d.user_code,interval:d.interval,expires:Date.now()+d.expires_in*1000}
}
export async function githubFinish(d,signal,request=json,delay=sleep){
  let wait=d.interval
  while(Date.now()<d.expires){
    await delay(wait*1000,null,{signal});signal.throwIfAborted()
    if(Date.now()>=d.expires)break
    const token=await request(ghtoken,{signal,body:{client_id:d.client,device_code:d.device,grant_type:'urn:ietf:params:oauth:grant-type:device_code'}})
    if(token.error==='authorization_pending')continue
    if(token.error==='slow_down'){wait=Math.max(wait+5,Number(token.interval)||0);if(wait>120)break;continue}
    if(token.error||token.scope!=='read:user'||!bearer(token.access_token)||String(token.token_type).toLowerCase()!=='bearer')break
    const user=await request(ghapi+'user',{signal,token:token.access_token})
    if(!validLogin(user.login))break
    return {method:'oauth',login:user.login,token:token.access_token,client:d.client}
  }
  throw Error(denied)
}
// OAuth callbacks accept a single code from the system browser. They cannot
// redirect to an arbitrary URL or log the code in an HTML error page.
export async function googleCode(client,open,signal){
  signal.throwIfAborted()
  const verifier=randomBytes(48).toString('base64url'),state=randomBytes(32).toString('base64url')
  let redirectUri,cleanup
  const result=new Promise((resolve,reject)=>{
    const fail=()=>reject(Error(denied))
    const server=http.createServer({maxHeaderSize:8192},(req,res)=>{
      const headers={'Content-Type':'text/plain; charset=UTF-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Connection':'close'}
      const rejectRequest=()=>{res.writeHead(400,headers);res.end('Invalid callback')}
      if(!redirectUri||req.method!=='GET'||req.headers.host!==new URL(redirectUri).host||!req.url?.startsWith('/?'))return rejectRequest()
      const p=new URL(req.url,redirectUri).searchParams
      if(p.getAll('state').length!==1||p.get('state')!==state)return rejectRequest()
      if(p.has('error')||p.getAll('code').length!==1||!typed(p.get('code'),/^[a-zA-Z0-9._~+/-]{8,2048}$/)){rejectRequest();fail();return}
      res.writeHead(200,headers);res.end('TechCode · Return to the app. / 请返回应用。')
      resolve({code:p.get('code'),code_verifier:verifier,redirect_uri:redirectUri})
    })
    cleanup=()=>{signal.removeEventListener('abort',fail);server.close();server.closeAllConnections()}
    server.on('error',fail);signal.addEventListener('abort',fail,{once:true})
    server.listen(0,'127.0.0.1',()=>{
      if(signal.aborted)return fail()
      redirectUri='http://127.0.0.1:'+server.address().port+'/'
      const query=new URLSearchParams({client_id:client,redirect_uri:redirectUri,response_type:'code',scope:mailScope,state,
        code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',access_type:'offline',prompt:'consent'})
      Promise.resolve().then(()=>open('https://accounts.google.com/o/oauth2/v2/auth?'+query)).catch(fail)
    })
  })
  try{return await result}finally{cleanup?.()}
}
function checked(token,refresh=false){
  if(!bearer(token.access_token)||String(token.token_type).toLowerCase()!=='bearer'||!(token.scope===mailScope||refresh&&!token.scope)||
    !Number.isInteger(token.expires_in)||token.expires_in<60||token.expires_in>86400)throw Error(denied)
  return {token:token.access_token,expires:Date.now()+1000*token.expires_in}
}
const clientInfo=(id,secret)=>({client_id:id,...(secret?{client_secret:secret}:{})})
export async function googleConnect(id,secret,open,signal,request=json,begin=googleCode){
  if(!googleID(id,secret))throw Error(badClient)
  const grant=await begin(id,open,signal)
  const data=await request(googleToken,{signal,body:{...clientInfo(id,secret),grant_type:'authorization_code',...grant}})
  const auth=checked(data)
  if(!bearer(data.refresh_token))throw Error(denied)
  const profile=await request(gmail+'profile?fields=emailAddress',{signal,token:auth.token})
  if(!typed(profile.emailAddress,/^[A-Z0-9._+%-]{1,64}@[A-Z0-9.-]{1,128}$/i))throw Error(denied)
  return {method:'oauth',login:profile.emailAddress,client:id,secret,refresh:data.refresh_token,...auth}
}
export async function refreshMail(stored,signal,request=json){
  if(!googleID(stored.client,stored.secret)||!bearer(stored.refresh))throw Error(denied)
  const token=await request(googleToken,{signal,body:{...clientInfo(stored.client,stored.secret),grant_type:'refresh_token',refresh_token:stored.refresh}})
  const next={...stored,...checked(token,true)}
  if(bearer(token.refresh_token))next.refresh=token.refresh_token
  return next
}
