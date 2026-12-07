import {repo,sem,buildId,filename,max,linuxVariants} from './update-feed.mjs'
const base='https://api.github.com/repos/'+repo+'/releases/',direct='https://github.com/'+repo+'/releases/'
const positive=n=>Number.isSafeInteger(n)&&n>0
export const feed='manifest'
function targetOf(id,target){
  if(id===undefined)return {url:base+'latest'}
  if(positive(id))return {url:base+'assets/'+id,asset:true}
  if(id===feed){
    const name=linuxVariants.includes(target)?'TechCode-desktop.json':'TechCode.json'
    return {url:direct+'latest/download/'+name,asset:true,manifest:name}
  }
  if(id?.target===target&&typeof id.version==='string'&&sem.test(id.version)){
    const name=filename(id.version,id.target)
    return {url:direct+'download/v'+id.version+'/'+name,asset:true}
  }
  throw Error('版本附件无效。')
}
function allowed(spec,from,to){
  try{
    const u=new URL(to,from)
    if(!spec.asset||u.protocol!=='https:'||u.username||u.password||u.hash)return false
    if(['https://release-assets.githubusercontent.com','https://objects.githubusercontent.com'].includes(u.origin))return u.href
    if(spec.manifest&&from===spec.url&&u.origin==='https://github.com'&&!u.search){
      const p='/'+repo+'/releases/download/v'
      if(u.pathname.startsWith(p)&&u.pathname.endsWith('/'+spec.manifest)&&sem.test(u.pathname.slice(p.length,-(spec.manifest.length+1))))return u.href
    }
  }catch{}
  return false
}
function failure(message,status,retryAt){return Object.assign(Error(message),{status,retryAt})}
const header=(h,k)=>String(h?.get?.(k)??h?.[k]??'')
export function responseError(code,h={},body='',now=Date.now()){
  if(code===200)return
  if(code===403||code===429){
    const retry=header(h,'retry-after').trim(),remaining=header(h,'x-ratelimit-remaining').trim(),reset=header(h,'x-ratelimit-reset').trim()
    const blocked=code===429||!!retry||remaining==='0'||/\b(?:(?:secondary|api|github) rate limit|rate limit exceeded|abuse detection mechanism)\b/i.test(body)
    if(blocked){
      const delay=/^\d+$/.test(retry)?now+1000*Number(retry):Date.parse(retry)
      const until=remaining==='0'&&/^\d+$/.test(reset)?1000*Number(reset):0
      const retryAt=Math.max(Number.isFinite(delay)?delay:0,until,now+1000)
      return failure('版本服务限制了请求，请稍后重试。',code,(!retry&&!until||!Number.isSafeInteger(retryAt))?now+60000:retryAt)
    }
    return failure('更新请求遭 GitHub 拒绝，请检查网络访问权限。',code)
  }
  if(code===404||code===410)return failure('找不到公开版本，请检查发布页面。',code)
  return failure('无法连接版本服务，请检查网络后重试。',code)
}
// Anonymous public requests only. A feed lookup may follow the GitHub tag
// redirect; every further hop must go directly to an approved release CDN.
export async function client(net,targetId=buildId){
  return async (id,limit=1048576,consume)=>{
    if(!positive(limit)||limit>max)throw Error('版本附件无效。')
    const spec=targetOf(id,targetId),{url}=spec
    const headers={Accept:spec.asset?'application/octet-stream':'application/vnd.github+json','User-Agent':'TechCode-Updates','Cache-Control':'no-cache'}
    const opts={headers,credentials:'omit',redirect:'manual'}
    const timeout=limit>1048576?600000:45000
    let total=0,redirects=0,target=url
    const chunks=[]
    const chunk=b=>{
      const buf=Buffer.isBuffer(b)?b:Buffer.from(b)
      total+=buf.length
      if(total>limit)throw Error('更新文件超过预期大小，已停止下载。')
      if(consume)consume(buf,total)
      else chunks.push(buf)
    }
    const redirect=location=>{
      const next=location&&allowed(spec,target,location)
      if(!next||++redirects>4)throw Error('已阻止未授权的下载地址。')
      target=next
    }
    if(net){
      await new Promise((resolve,reject)=>{
        const req=net.request({...opts,url,partition:'techcode-release',useSessionCookies:false})
        let done=false
        const fail=err=>{
          if(done)return
          done=true;clearTimeout(timer);reject(err);req.abort()
        }
        const timer=setTimeout(()=>fail(Error('检查或下载更新超时，请重试。')),timeout)
        for(const [k,v] of Object.entries(headers))req.setHeader?.(k,v)
        req.on('error',fail)
        req.on('redirect',(_status,_method,location)=>{try{redirect(location);req.followRedirect()}catch(e){fail(e)}})
        req.on('response',res=>{
          let errorText='',err=responseError(res.statusCode,res.headers)
          res.on('error',fail)
          res.on('close',()=>fail(Error('更新连接中断。')))
          res.on('aborted',()=>fail(Error('下载中断。')))
          if(err&&(res.statusCode!==403||err.retryAt)){fail(err);return}
          res.on('data',b=>{if(!done)try{
            if(err){errorText+=Buffer.from(b).subarray(0,4096-errorText.length).toString();if(errorText.length>=4096)fail(responseError(403,res.headers,errorText))}
            else chunk(b)
          }catch(e){fail(e)}})
          res.on('end',()=>{if(!done){
            if(err){fail(responseError(403,res.headers,errorText));return}
            done=true;clearTimeout(timer);resolve()
          }})
        })
        req.end()
      })
    }else{
      const signal=AbortSignal.timeout(timeout)
      while(true){
        const res=await fetch(target,{...opts,signal})
        if([301,302,303,307,308].includes(res.status)){
          await res.body?.cancel();redirect(res.headers.get('location'));continue
        }
        const err=responseError(res.status,res.headers)
        if(err){
          if(res.status===403&&!err.retryAt&&res.body){
            let msg=''
            for await(const b of res.body){msg+=Buffer.from(b).subarray(0,4096-msg.length).toString();if(msg.length>=4096)break}
            throw responseError(403,res.headers,msg)
          }
          await res.body?.cancel();throw err
        }
        for await(const buf of res.body)chunk(buf)
        break
      }
    }
    return consume?total:Buffer.concat(chunks,total)
  }
}
