import fs from 'node:fs'
import path from 'node:path'
import {createHash,createPublicKey,verify} from 'node:crypto'
import {inside} from './paths.mjs'
import {read,put} from './store.mjs'
export const publicKey='MCowBQYDK2VwAyEAnac6zbeWmM/tshXuFuKgeb5FLt3u5egSr7QHKHRVk8I='
export const repo='Zeruik/TechCode'
const sem=/^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/
export function newer(a,b){
  if(!sem.test(a)||!sem.test(b))return false
  const left=a.split('.'),right=b.split('.')
  for(let n=0;n<3;n++)if(left[n]!==right[n])return +left[n]>+right[n]
  return false
}
export const buildId=process.platform==='win32'?'x64':process.platform+'-'+process.arch
export function payload(v,hash,target=buildId){return Buffer.from(repo+'\n'+v+'\n'+target+'\n'+hash+'\n')}
export function verifyRelease(v,hash,signature,key=publicKey,target=buildId){
  if(!sem.test(v)||!/^[\da-f]{64}$/.test(hash)||!/^[a-zA-Z0-9+/]{86}==$/.test(signature))return false
  return verify(null,payload(v,hash,target),createPublicKey({key:Buffer.from(key,'base64'),type:'spki',format:'der'}),Buffer.from(signature,'base64'))
}
const base='https://api.github.com/repos/'+repo+'/releases/'
const max=280*1024*1024
const positive=n=>Number.isSafeInteger(n)&&n>0
export function filename(v,id=buildId){
  const suffix={x64:'x64-Setup.exe','linux-x64':'linux-x64.deb','darwin-arm64':'macOS-arm64.dmg','darwin-x64':'macOS-x64.dmg'}[id]
  if(!suffix)throw Error('不支持的系统架构。')
  return 'TechCode-'+v+'-'+suffix
}
function stable(r){
  const v=typeof r?.tag_name==='string'&&r.tag_name.slice(1)
  if(!v||r.tag_name!=='v'+v||r.draft||r.prerelease||!sem.test(v)||!Array.isArray(r.assets))throw Error('没有有效的稳定版。')
  return v
}
export function release(r){
  const v=stable(r),name=filename(v)
  const exe=r.assets.find(a=>a?.name===name),sig=r.assets.find(a=>a?.name===name+'.sig')
  const hash=/^sha256:([0-9a-f]{64})$/.exec(exe?.digest)?.[1]
  if(!hash||!positive(exe.id)||!positive(sig?.id)||!positive(exe.size)||!(exe.size<max&&sig.size>=88&&sig.size<160))throw Error('缺少可验证的安装包或签名。请查看发布页面。')
  return {v,name,hash,exe:exe.id,size:exe.size,sig:sig.id}
}
// Use anonymous transport only. Never read Git configuration, credentials, or
// release-provided URLs. Asset IDs come from this exact repository's release.
function assetHost(target){
  try{
    const u=new URL(target)
    return !u.username&&!u.password&&[
      'https://release-assets.githubusercontent.com','https://objects.githubusercontent.com'
    ].includes(u.origin)
  }catch{return false}
}
function status(code){
  if(code===403||code===429)throw Error('版本服务限制了请求，请稍后重试。')
  if(code===404)throw Error('找不到公开版本，请检查发布页面。')
  if(code!==200)throw Error('无法连接版本服务，请检查网络后重试。')
}
export async function client(net){
  return async (id,limit=1048576,consume)=>{
    if(id!==undefined&&!positive(id)||!positive(limit)||limit>max)throw Error('版本附件无效。')
    const url=base+(id?'assets/'+id:'latest')
    const headers={Accept:id?'application/octet-stream':'application/vnd.github+json','User-Agent':'TechCode-Updates','Cache-Control':'no-cache'}
    const opts={headers,credentials:'omit',redirect:'manual'}
    const timeout=limit>1048576?600000:45000
    let total=0,redirects=0
    const chunks=[]
    const chunk=buf=>{
      total+=buf.length
      if(total>limit)throw Error('更新文件超过预期大小，已停止下载。')
      if(consume)consume(buf,total)
      else chunks.push(buf)
    }
    const redirect=target=>{
      if(!id||++redirects>3||!assetHost(target))throw Error('已阻止未授权的下载地址。')
    }
    if(net){
      // Electron's network stack uses the system proxy. Validate each redirect
      // synchronously before Chromium follows it.
      await new Promise((resolve,reject)=>{
        const req=net.request({...opts,url,partition:'techcode-release'})
        let done=false
        const fail=err=>{
          if(done)return
          done=true;clearTimeout(timer);reject(err);req.abort()
        }
        const timer=setTimeout(()=>fail(Error('检查或下载更新超时，请重试。')),timeout)
        req.on('error',fail)
        req.on('redirect',(_status,_method,target)=>{
          try{redirect(target);req.followRedirect()}catch(e){fail(e)}
        })
        req.on('response',res=>{
          res.on('error',fail)
          res.on('close',()=>fail(Error('更新连接中断。')))
          res.on('aborted',()=>fail(Error('下载中断。')))
          try{status(res.statusCode)}catch(e){fail(e);return}
          res.on('data',buf=>{if(!done)try{chunk(buf)}catch(e){fail(e)}})
          res.on('end',()=>{if(!done){done=true;clearTimeout(timer);resolve()}})
        })
        req.end()
      })
    }else{
      let target=url
      const signal=AbortSignal.timeout(timeout)
      while(true){
        const res=await fetch(target,{...opts,signal})
        if([301,302,303,307,308].includes(res.status)){
          await res.body?.cancel()
          target=res.headers.get('location');redirect(target);continue
        }
        status(res.status)
        for await(const buf of res.body)chunk(buf)
        break
      }
    }
    return consume?total:Buffer.concat(chunks,total)
  }
}
async function signature(api,meta){
  const sig=(await api(meta.sig,256)).toString().trim()
  if(!verifyRelease(meta.v,meta.hash,sig))throw Error('发布签名未通过校验，已阻止下载。')
  return sig
}
export async function checkedAssets(api,meta){
  const sig=await signature(api,meta)
  const bytes=await api(meta.exe,meta.size)
  if(bytes.length!==meta.size||createHash('sha256').update(bytes).digest('hex')!==meta.hash)throw Error('文件校验失败。未安装。')
  return {bytes,sig}
}
function digest(file){
  const hash=createHash('sha256'),buf=Buffer.allocUnsafe(1024*1024),fd=fs.openSync(file,'r')
  try{
    let n
    while((n=fs.readSync(fd,buf))>0)hash.update(buf.subarray(0,n))
    return hash.digest('hex')
  }finally{fs.closeSync(fd)}
}
const day=86400000
export class Updates{
  constructor(dir,version,send,net){
    this.dir=dir;this.version=version;this.send=send;this.net=net
    this.file=inside(dir,'update-state.json',true)
    let saved
    try{saved=read(this.file,{})}catch{}
    this.info={auto:saved?.auto!==false}
    const last=saved?.last
    if(last&&typeof last.v==='string'&&sem.test(last.v)&&positive(last.at)&&last.at<=Date.now()&&
      (last.v===version||newer(last.v,version)&&verifyRelease(last.v,last.hash,last.sig))){
      this.last=last
      Object.assign(this.info,{v:last.v,verifiedAt:last.at,cached:true})
    }
    this.ready=null
  }
  save(){put(this.file,{auto:this.info.auto,last:this.last})}
  view(){
    return {...this.info,manual:process.platform!=='win32',busy:!!this.busy,ready:!!this.ready,progress:this.progress??null,available:newer(this.info.v,this.version)}
  }
  emit(){this.send({type:'updater',update:this.view()})}
  setting(value){
    this.info.auto=!!value;this.save();this.emit();this.auto(true)
  }
  auto(startup=false){
    const elapsed=Date.now()-(this.info.time||0)
    if(!this.busy&&this.info.auto&&(startup||elapsed<0||elapsed>=(this.info.error?day/4:day)))return this.check().catch(()=>{})
  }
  async download(api,meta,sig){
    const folder=inside(this.dir,'updates/'+meta.hash,true)
    fs.mkdirSync(folder,{recursive:true})
    const file=inside(this.dir,path.join(folder,meta.name),true)
    // Reuse a previously completed download after restart, but only after
    // reverifying its content against the current signed release.
    if(!fs.existsSync(file)||fs.statSync(file).size!==meta.size||digest(file)!==meta.hash){
      const part=inside(this.dir,path.join(folder,'installer.part'),true)
      // Only one update can run per profile. Clear incomplete downloads after a crash.
      if(fs.existsSync(part))fs.unlinkSync(part)
      const hash=createHash('sha256'),fd=fs.openSync(part,'wx')
      try{
        let total
        try{
          total=await api(meta.exe,meta.size,(buf,n)=>{
            if(fs.writeSync(fd,buf)!==buf.length)throw Error('写入不完整，请检查剩余磁盘空间。')
            hash.update(buf)
            const percent=Math.floor(n/meta.size*100)
            if(this.progress!==percent){this.progress=percent;this.emit()}
          })
        }finally{fs.closeSync(fd)}
        if(total!==meta.size||hash.digest('hex')!==meta.hash)throw Error('文件校验失败。未安装。')
        fs.renameSync(inside(this.dir,part),inside(this.dir,file,true))
      }finally{
        if(fs.existsSync(inside(this.dir,part,true)))fs.unlinkSync(part)
      }
    }
    this.ready={...meta,sig,file}
  }
  async check(download=false){
    if(this.busy)throw Error('正在检查或下载新版本。')
    this.busy=true;this.progress=download?0:null;this.emit()
    try{
      const api=await client(this.net)
      const r=JSON.parse(await api()),v=stable(r),prior=this.info.v
      if(newer(this.version,v)||newer(prior,v))throw Error('版本服务暂未同步，请稍后重试。')
      if(v!==this.ready?.v)this.ready=null
      if(newer(v,this.version)){
        const meta=release(r)
        if(meta.hash!==this.ready?.hash)this.ready=null
        const sig=await signature(api,meta)
        this.last={v,hash:meta.hash,sig,at:Date.now()};this.save()
        Object.assign(this.info,{v,verifiedAt:this.last.at,cached:false})
        if(download){
          if(v!==prior)throw Error('已发现更新的版本，请核对版本号后再点下载。')
          await this.download(api,meta,sig)
        }
      }else{
        this.last={v,at:Date.now()};this.save()
        Object.assign(this.info,{v,verifiedAt:this.last.at,cached:false})
      }
      this.info.error=null
    }catch(e){
      this.info.cached=!!this.last
      this.info.error=/^[\u3400-\u9fff]/.test(e.message)?e.message:'检查或下载失败，请核对网络与磁盘空间后重试。'
      throw Error(this.info.error)
    }finally{
      this.info.time=Date.now();this.busy=false;this.progress=null;this.emit()
    }
    return this.view()
  }
  installer(){
    const r=this.ready
    if(!r||this.busy||!newer(r.v,this.version))throw Error('请重新下载新版。')
    try{
      const file=inside(this.dir,r.file)
      if(fs.statSync(file).size!==r.size||!verifyRelease(r.v,digest(file),r.sig))throw Error()
      return file
    }catch{
      this.ready=null;this.info.error='下载文件已变更或丢失，请重新下载。';this.emit()
      throw Error(this.info.error)
    }
  }
}
