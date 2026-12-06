import fs from 'node:fs'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {createHash,createPublicKey,randomUUID,verify} from 'node:crypto'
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
export function payload(v,hash){return Buffer.from(repo+'\n'+v+'\nx64\n'+hash+'\n')}
export function verifyRelease(v,hash,signature,key=publicKey){
  if(!sem.test(v)||!/^[\da-f]{64}$/.test(hash)||!/^[a-zA-Z0-9+/]{86}==$/.test(signature))return false
  return verify(null,payload(v,hash),createPublicKey({key:Buffer.from(key,'base64'),type:'spki',format:'der'}),Buffer.from(signature,'base64'))
}
const base='repos/'+repo+'/releases/'
const max=280*1024*1024
export function release(r){
  const v=r?.tag_name?.slice(1)
  if(r?.tag_name!=='v'+v||r.draft||r.prerelease||!sem.test(v)||!Array.isArray(r.assets))throw Error('没有有效的稳定版。')
  const name='TechCode-'+v+'-x64-Setup.exe'
  const exe=r.assets.find(a=>a.name===name),sig=r.assets.find(a=>a.name===name+'.sig')
  const hash=/^sha256:([0-9a-f]{64})$/.exec(exe?.digest)?.[1]
  if(!hash||!Number.isSafeInteger(exe.id)||!Number.isSafeInteger(sig?.id)||!(exe.size>0&&exe.size<max&&sig.size>=88&&sig.size<160))throw Error('缺少可验证的安装包或签名。请查看发布页面。')
  return {v,name,hash,exe:exe.id,size:exe.size,sig:sig.id}
}
// Never invoke a command in the open project. Use the local GitHub login only for
// the fixed repository. No token or release URL from a project reaches the renderer.
function command(bin,args,env,input='',maxBuffer=1048576){
  return new Promise((resolve,reject)=>{
    const out=execFile(bin,args,{cwd:path.dirname(bin),env,encoding:'buffer',maxBuffer,windowsHide:true,timeout:maxBuffer>1048576?600000:40000},(err,stdout)=>{
      if(err)reject(Error('无法连接私有版本库。请检查网络和本机 GitHub 登录。'))
      else resolve(stdout)
    })
    out.stdin?.on('error',()=>{});out.stdin?.end(input)
  })
}
export async function client(){
  const base=process.env.ProgramFiles
  const gh=path.join(base,'GitHub CLI','gh.exe')
  if(!fs.existsSync(gh))throw Error('请安装 GitHub CLI 并登录有权访问仓库的账户，也可以手动下载。')
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(GH_|GIT_|GCM_|GITHUB_)|KEY|TOKEN|SECRET|PASSWORD/i.test(k)))
  Object.assign(env,{GH_HOST:'github.com',GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1',GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never'})
  const git=path.join(base,'Git','cmd','git.exe')
  if(fs.existsSync(git)){
    try{
      const info=await command(git,['-c','credential.interactive=false','credential','fill'],env,'protocol=https\nhost=github.com\nusername=Zeruik\n\n')
      const token=/^password=([^\r\n]+)/m.exec(info.toString())?.[1]
      if(token)env.GH_TOKEN=token
    }catch{}
  }
  return (id,limit)=>command(gh,['api','--hostname','github.com',...(id?['-H','Accept: application/octet-stream']:[]),'repos/'+repo+'/releases/'+(id?'assets/'+id:'latest')],env,'',limit)
}
export async function checkedAssets(api,meta){
  const sig=(await api(meta.sig,256)).toString().trim()
  if(!verifyRelease(meta.v,meta.hash,sig))throw Error('发布签名未通过校验，已阻止下载。')
  const bytes=await api(meta.exe,meta.size+1)
  if(bytes.length!==meta.size||createHash('sha256').update(bytes).digest('hex')!==meta.hash)throw Error('文件校验失败。未安装。')
  return {bytes,sig}
}
export class Updates{
  constructor(dir,version,send){
    this.dir=dir;this.version=version;this.send=send;this.file=inside(dir,'update-state.json',true)
    try{this.info=read(this.file,{})}catch{this.info={}}
    this.ready=null
  }
  view(){return {...this.info,busy:!!this.busy,ready:!!this.ready,available:newer(this.info.v,this.version)}}
  emit(){this.send({type:'updater',update:this.view()})}
  setting(value){this.info.auto=!!value;put(this.file,this.info);this.emit();this.auto()}
  auto(){
    if(this.info.auto&&Date.now()-(this.info.time||0)>=(this.info.error?1:7)*86400000)this.check().catch(()=>{})
  }
  async check(download=false){
    if(this.busy)throw Error('正在检查或下载新版本。')
    this.busy=true;this.emit()
    try{
      const api=await client()
      const r=JSON.parse(await api()),v=String(r.tag_name).slice(1)
      if(!sem.test(v))throw Error('无有效版本。')
      if(newer(v,this.version)){
        const meta=release(r)
        if(download){
          if(meta.v!==this.info.v)throw Error('发布已变化，请重新检查。')
          const {bytes,sig}=await checkedAssets(api,meta)
          const file=inside(this.dir,'updates/'+randomUUID()+'/'+meta.name,true)
          fs.mkdirSync(path.dirname(file),{recursive:true})
          fs.writeFileSync(file,bytes,{flag:'wx'})
          this.ready={...meta,sig,file}
        }
      }
      if(v!==this.ready?.v)this.ready=null
      Object.assign(this.info,{time:Date.now(),v,error:null})
    }catch(e){
      this.info.error=/^[\u3400-\u9fff]/.test(e.message)?e.message:'检查失败，请稍后重试。'
      this.info.time=Date.now()
      throw Error(this.info.error)
    }finally{this.busy=false;put(this.file,this.info);this.emit()}
    return this.view()
  }
  installer(){
    const r=this.ready
    if(!r||this.busy||!newer(r.v,this.version))throw Error('请重新下载新版。')
    const file=inside(this.dir,r.file)
    if(fs.statSync(file).size!==r.size||!verifyRelease(r.v,createHash('sha256').update(fs.readFileSync(file)).digest('hex'),r.sig))throw Error('下载后文件已改变，已阻止安装。')
    return file
  }
}
