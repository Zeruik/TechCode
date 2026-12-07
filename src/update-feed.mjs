import {createPublicKey,verify} from 'node:crypto'

export const publicKey='MCowBQYDK2VwAyEAnac6zbeWmM/tshXuFuKgeb5FLt3u5egSr7QHKHRVk8I='
export const repo='Zeruik/TechCode'
export const sem=/^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/
export const buildId=process.platform==='win32'&&process.arch==='x64'?'x64':process.platform+'-'+process.arch
export const platforms=['x64','linux-x64','darwin-arm64','darwin-x64']
export const linuxVariants=['linux-uos-x64','linux-kylin-x64']
export const desktopPlatforms=[...platforms,...linuxVariants]
export const max=280*1024*1024
export const packageSize=n=>Number.isSafeInteger(n)&&n>=8*1024*1024&&n<=max
export function newer(a,b){
  if(!sem.test(a)||!sem.test(b))return false
  const left=a.split('.'),right=b.split('.')
  for(let n=0;n<3;n++)if(left[n]!==right[n])return +left[n]>+right[n]
  return false
}
export function filename(v,id=buildId){
  if(typeof v!=='string'||!sem.test(v)||!desktopPlatforms.includes(id))throw Error('不支持的版本或系统架构。')
  const suffix={x64:'x64-Setup.exe','linux-x64':'linux-x64.deb','linux-uos-x64':'UOS-desktop-x64.deb','linux-kylin-x64':'Kylin-desktop-x64.deb','darwin-arm64':'macOS-arm64.dmg','darwin-x64':'macOS-x64.dmg'}[id]
  return 'TechCode-'+v+'-'+suffix
}
export function payload(v,hash,target=buildId){return Buffer.from(repo+'\n'+v+'\n'+target+'\n'+hash+'\n')}
export function verifyRelease(v,hash,signature,key=publicKey,target=buildId){
  if(typeof v!=='string'||!sem.test(v)||!desktopPlatforms.includes(target)||typeof hash!=='string'||!/^[\da-f]{64}$/.test(hash)||typeof signature!=='string'||!/^[a-zA-Z0-9+/]{86}==$/.test(signature))return false
  try{return verify(null,payload(v,hash,target),createPublicKey({key:Buffer.from(key,'base64'),type:'spki',format:'der'}),Buffer.from(signature,'base64'))}catch{return false}
}
export function stable(r){
  const v=typeof r?.tag_name==='string'&&r.tag_name.slice(1)
  if(!v||r.tag_name!=='v'+v||r.draft||r.prerelease||!sem.test(v)||!Array.isArray(r.assets))throw Error('没有有效的稳定版。')
  return v
}
const positive=n=>Number.isSafeInteger(n)&&n>0
export function release(r,id=buildId){
  const v=stable(r),name=filename(v,id)
  const pick=n=>r.assets.filter(a=>a?.name===n)
  const exe=pick(name),sigs=pick(name+'.sig'),a=exe[0],s=sigs[0]
  const hash=/^sha256:([0-9a-f]{64})$/.exec(a?.digest)?.[1]
  if(exe.length!==1||sigs.length!==1||!hash||!positive(a.id)||!positive(s.id)||!packageSize(a.size)||!(s.size>=88&&s.size<160))throw Error('缺少可验证的安装包或签名。请查看发布页面。')
  return {v,name,hash,exe:a.id,size:a.size,sig:s.id}
}
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...keys].sort().join(',')
// Every artifact carries its existing publisher signature over the repository,
// version, platform and digest. No URLs or executable names are supplied by the feed.
export function manifest(f,target=buildId,key=publicKey){
  const extended=linuxVariants.includes(target)
  const ids=extended?desktopPlatforms:platforms
  if(!ids.includes(target)||!exact(f,['schema','repository','version','artifacts'])||f.schema!==(extended?2:1)||f.repository!==repo||typeof f.version!=='string'||!sem.test(f.version)||!exact(f.artifacts,ids))throw Error('更新清单格式无效。')
  const v=f.version,name=filename(v,target)
  for(const id of ids){
    const a=f.artifacts[id]
    if(!exact(a,['size','sha256','signature'])||!packageSize(a.size)||!verifyRelease(v,a.sha256,a.signature,key,id))throw Error('发布签名未通过校验，已阻止下载。')
  }
  const a=f.artifacts[target]
  return {v,name,size:a.size,hash:a.sha256,signed:a.signature,exe:{version:v,target}}
}
