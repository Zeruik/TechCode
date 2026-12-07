import fs from 'node:fs'
import path from 'node:path'
import {desktops,desktopName} from './linux-desktops.mjs'
import {repo,platforms,filename,manifest,verifyRelease} from '../src/update-feed.mjs'
import {digest} from '../src/update.mjs'
import {version} from '../src/team.mjs'

// Run after signing all four release archives. No private key or network needed.
// Emit the public feed only after every archived digest and signature validates.
const dir=path.resolve('out'),artifacts={}
for(const id of platforms){
  const file=path.join(dir,filename(version,id))
  const s=fs.lstatSync(file),sig=fs.lstatSync(file+'.sig')
  if(!s.isFile()||s.isSymbolicLink()||!sig.isFile()||sig.size>160)throw Error('Invalid release asset: '+id)
  artifacts[id]={size:s.size,sha256:digest(file),signature:fs.readFileSync(file+'.sig','utf8').trim()}
}
// 2.2.0 clients require exactly the four canonical platform IDs in schema 1.
for(const desktop of desktops){
  const file=path.join(dir,desktopName(version,desktop))
  const sig=fs.readFileSync(file+'.sig','utf8').trim()
  if(!verifyRelease(version,digest(file),sig,undefined,'linux-x64'))
    throw Error('Invalid desktop package signature: '+desktop.name)
}
const data={schema:1,repository:repo,version,artifacts}
manifest(data,'x64')
const tmp=path.join(dir,'TechCode.json.'+process.pid+'.tmp')
try{
  fs.writeFileSync(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
  fs.renameSync(tmp,path.join(dir,'TechCode.json'))
}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
console.log('Verified '+platforms.length+' signed archives for v'+version+' and wrote out/TechCode.json')
