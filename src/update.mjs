import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {inside} from './paths.mjs'
import {read,put,readPreferences,preferenceError} from './store.mjs'
import {buildId,publicKey,sem,packageSize,filename,verifyRelease,manifest,newer,release,stable} from './update-feed.mjs'
import {client,feed} from './update-network.mjs'
export {publicKey,repo,payload,newer,filename,buildId,verifyRelease,release} from './update-feed.mjs'
export {client} from './update-network.mjs'

async function signature(api,meta,key=publicKey,target=buildId){
  const sig=(await api(meta.sig,256)).toString().trim()
  if(!verifyRelease(meta.v,meta.hash,sig,key,target))throw Error('发布签名未通过校验，已阻止下载。')
  return sig
}
export async function checkedAssets(api,meta){
  const sig=await signature(api,meta)
  const bytes=await api(meta.exe,meta.size)
  if(bytes.length!==meta.size||createHash('sha256').update(bytes).digest('hex')!==meta.hash)throw Error('文件校验失败。未安装。')
  return {bytes,sig}
}
export function digest(file){
  const hash=createHash('sha256'),buf=Buffer.allocUnsafe(1024*1024),fd=fs.openSync(file,'r')
  try{
    let n
    while((n=fs.readSync(fd,buf))>0)hash.update(buf.subarray(0,n))
    return hash.digest('hex')
  }finally{fs.closeSync(fd)}
}
export const calendarDay=(ms)=>{const d=new Date(ms);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
const positive=n=>Number.isSafeInteger(n)&&n>0
// Classify the last failure so the interface can offer the right next step
// instead of collapsing network, rate-limit and signature problems into one line.
const errorKind=e=>{
  if(positive(e.retryAt)||e.status===429)return 'limited'
  if(/签名/.test(e.message))return 'signature'
  if(/磁盘|空间|ENOSPC/.test(e.message))return 'disk'
  if(Number.isSafeInteger(e.status)||/网络|连接|超时|中断|拒绝/.test(e.message))return 'network'
  return 'unknown'
}
export class Updates{
  constructor(dir,version,send,net,{key=publicKey,now=Date.now,target=buildId}={}){
    this.target=target;this.dir=dir;this.version=version;this.send=send;this.net=net;this.key=key;this.now=now
    this.file=inside(dir,'update-state.json',true)
    let saved
    try{saved=read(this.file,{})}catch{}
    const auto=saved?.auto!==false,autoDownload=auto&&saved?.autoDownload===true
    this.info={auto,autoDownload,idleInstall:autoDownload&&saved?.idleInstall===true,errorKind:null}
    this.ready=null;this.started=false
    if(positive(saved?.lastAttempt))Object.assign(this.info,{lastAttempt:saved.lastAttempt,time:saved.lastAttempt})
    if(typeof saved?.attemptDay==='string'&&/^\d{4}-\d\d-\d\d$/.test(saved.attemptDay))this.attemptDay=saved.attemptDay
    if(positive(saved?.retryAt)&&saved.retryAt>now())this.info.retryAt=saved.retryAt
    const last=saved?.last
    if(last&&typeof last.v==='string'&&sem.test(last.v)&&positive(last.at)&&
      (last.v===version||newer(last.v,version)&&verifyRelease(last.v,last.hash,last.sig,key,this.target))){
      this.last={v:last.v,at:last.at,...(verifyRelease(last.v,last.hash,last.sig,key,this.target)?{hash:last.hash,sig:last.sig}:{}),...(packageSize(last.size)?{size:last.size}:{})}
      Object.assign(this.info,{v:last.v,verifiedAt:last.at,cached:true,size:this.last.size})
      if(newer(last.v,version)&&this.last.hash)this.restore()
    }
  }
  fileFor(meta){return inside(this.dir,path.join('updates',meta.hash,filename(meta.v,this.target)),true)}
  restore(){
    try{
      const m=this.last,file=this.fileFor(m),size=fs.statSync(inside(this.dir,file)).size
      if(!packageSize(size)||m.size&&m.size!==size||digest(file)!==m.hash||!verifyRelease(m.v,m.hash,m.sig,this.key,this.target))return
      this.ready={v:m.v,hash:m.hash,sig:m.sig,file,size};this.info.size=size
    }catch{}
  }
  save(){const {auto,autoDownload,idleInstall,lastAttempt,retryAt}=this.info;put(this.file,{auto,autoDownload,idleInstall,lastAttempt,attemptDay:this.attemptDay,retryAt,last:this.last})}
  view(){return {...this.info,idleSupported:process.platform==='win32',busy:!!(this.busy||this.installing),installing:!!this.installing,restart:!!this.installedExecutable,ready:!!this.ready,phase:this.phase||null,progress:this.progress??null,received:this.received??(this.ready?.size||0),available:newer(this.info.v,this.version)}}
  emit(){this.send({type:'updater',update:this.view()})}
  setting(value){
    this.info.auto=value===true
    if(!this.info.auto){this.info.autoDownload=false;this.info.idleInstall=false}
    this.save();this.emit();return this.view()
  }
  configure({download,idle}={}){
    if(download!==undefined&&typeof download!=='boolean'||idle!==undefined&&typeof idle!=='boolean')throw Error('更新设置无效。')
    if(download!==undefined)this.info.autoDownload=this.info.auto&&download
    if(!this.info.autoDownload)this.info.idleInstall=false
    else if(idle!==undefined)this.info.idleInstall=idle
    this.save();this.emit();return this.view()
  }
  auto(startup=false){
    if(!startup||this.started)return
    this.started=true
    if(this.info.auto&&!this.busy&&this.attemptDay!==calendarDay(this.now())&&!(this.info.retryAt>this.now()))return this.check().catch(()=>{})
  }
  // The feed manifest is the zero-quota path, but a partial or tampered manifest
  // must not block the per-target signed release path: fall back to the releases
  // API (which spends anonymous quota) before giving up.
  async apiRelease(api){
    const r=JSON.parse(await api()),v=stable(r)
    if(newer(this.version,v)||newer(this.info.v,v))throw Error('版本服务暂未同步，请稍后重试。')
    const meta=release(r,this.target)
    return {...meta,source:'api',signed:await signature(api,meta,this.key,this.target)}
  }
  async metadata(api){
    let bytes
    try{bytes=await api(feed,65536)}catch(e){
      if(![404,410,500,502,503,504].includes(e.status))throw e
      return this.apiRelease(api)
    }
    let problem
    try{return {...manifest(JSON.parse(bytes),this.target,this.key),source:'feed'}}
    catch(e){problem=e instanceof SyntaxError?Error('更新清单格式无效。'):e}
    try{return await this.apiRelease(api)}
    catch(inner){
      // Prefer the actionable "not synced yet" message when the manifest simply
      // lags behind the release; otherwise keep the manifest failure reason.
      throw problem.message==='更新清单格式无效。'&&/同步/.test(inner.message)?inner:problem
    }
  }
  async download(api,meta,automatic){
    const folder=inside(this.dir,'updates/'+meta.hash,true)
    fs.mkdirSync(folder,{recursive:true})
    const file=this.fileFor(meta)
    if(!fs.existsSync(file)||fs.statSync(file).size!==meta.size||digest(file)!==meta.hash){
      const part=inside(this.dir,path.join(folder,'installer.part'),true)
      if(fs.existsSync(part))fs.unlinkSync(part)
      const hash=createHash('sha256'),fd=fs.openSync(part,'wx')
      try{
        let total
        try{
          total=await api(meta.exe,meta.size,(buf,n)=>{
            if(automatic&&!(this.info.auto&&this.info.autoDownload))throw Error('已取消自动下载。')
            if(fs.writeSync(fd,buf)!==buf.length)throw Error('写入不完整，请检查剩余磁盘空间。')
            hash.update(buf);this.received=n
            const percent=Math.floor(n/meta.size*100)
            if(this.progress!==percent){this.progress=percent;this.emit()}
          })
        }finally{fs.closeSync(fd)}
        if(total!==meta.size||hash.digest('hex')!==meta.hash)throw Error('文件校验失败。未安装。')
        fs.renameSync(inside(this.dir,part),inside(this.dir,file,true))
      }finally{if(fs.existsSync(inside(this.dir,part,true)))fs.unlinkSync(part)}
    }
    this.ready={v:meta.v,hash:meta.hash,sig:meta.signed,size:meta.size,file}
  }
  async check(download=false,{manual=false}={}){
    if(this.installedExecutable)return this.view()
    if(this.busy||this.installing)throw Error('正在检查或下载新版本。')
    if(download&&this.ready){this.installer();return this.view()}
    // A stored back-off only suppresses background checks. The signed manifest is
    // served as a release asset and never spends the anonymous GitHub API quota,
    // so a manual click must reach the network instead of silently doing nothing.
    if(this.info.retryAt>this.now()&&!manual)throw Error('版本服务限制了请求，请稍后重试。')
    delete this.info.retryAt
    const t=this.now()
    this.info.lastAttempt=t;this.info.time=t;this.attemptDay=calendarDay(t);this.save()
    this.busy=true;this.phase='checking';this.progress=null;this.received=0;this.emit()
    try{
      const api=await client(this.net,this.target),meta=await this.metadata(api),{v,hash,signed,size,source}=meta,prior=this.info.v
      if(newer(this.version,v)||newer(prior,v))throw Error('版本服务暂未同步，请稍后重试。')
      if(v===prior&&this.last?.hash&&this.last.hash!==hash)throw Error('同一版本的签名文件已更改，请核对发布页面。')
      if(v!==this.ready?.v||hash!==this.ready?.hash)this.ready=null
      this.last={v,hash,sig:signed,size,at:this.now()};this.save()
      Object.assign(this.info,{v,size,source,verifiedAt:this.last.at,cached:false,error:null,errorKind:null})
      if(newer(v,this.version)&&!this.ready&&(download||this.info.auto&&this.info.autoDownload)){
        if(download&&v!==prior)throw Error('已发现更新的版本，请核对版本号后再点下载。')
        this.phase='downloading';this.progress=0;this.emit()
        await this.download(api,meta,!download)
      }
    }catch(e){
      this.info.cached=!!this.last
      if(positive(e.retryAt)){
        this.info.retryAt=e.retryAt
        // A rate-limit that resets later today must not consume the single daily
        // attempt; otherwise one 403 blocks every check until tomorrow.
        if(calendarDay(e.retryAt)===this.attemptDay)delete this.attemptDay
        this.save()
      }
      this.info.error=/^[\u3400-\u9fff]/.test(e.message)?e.message:'检查或下载失败，请核对网络与磁盘空间后重试。'
      this.info.errorKind=errorKind(e)
      throw Error(this.info.error)
    }finally{
      this.busy=false;this.phase=null;this.progress=null;this.received=this.ready?.size||0;this.emit()
    }
    return this.view()
  }
  // An already running copy cannot assume the saved preferences still
  // match the profile it read at startup. Do not discard a good download.
  preflight(){
    try{readPreferences(path.join(this.dir,'preferences.json'))}
    catch(e){
      this.info.error=preferenceError
      this.info.errorKind=null
      this.emit()
      throw e
    }
    if(this.info.error===preferenceError)this.info.error=null
    return this.installer()
  }
  installer(){
    const r=this.ready
    if(!r||this.busy||!newer(r.v,this.version))throw Error('请重新下载新版。')
    try{
      const file=this.fileFor(r)
      if(r.file!==file||!packageSize(r.size)||fs.statSync(file).size!==r.size||!verifyRelease(r.v,r.hash,r.sig,this.key,this.target)||digest(file)!==r.hash)throw Error()
      return file
    }catch{
      this.ready=null;this.info.error='下载文件已变更或丢失，请重新下载。';this.info.errorKind=null;this.emit()
      throw Error(this.info.error)
    }
  }
}
