import fs from 'node:fs'
import path from 'node:path'
import {repo,platforms,desktopPlatforms,filename,manifest} from '../src/update-feed.mjs'
import {digest} from '../src/update.mjs'
import {version} from '../src/team.mjs'

const dir=path.resolve('out'),artifacts={}
for(const id of desktopPlatforms){
  const file=path.join(dir,filename(version,id))
  const s=fs.lstatSync(file),sig=fs.lstatSync(file+'.sig')
  if(!s.isFile()||!sig.isFile()||sig.size>160)throw Error('Invalid release asset: '+id)
  artifacts[id]={size:s.size,sha256:digest(file),signature:fs.readFileSync(file+'.sig','utf8').trim()}
}
// Keep the exact four-platform schema parsed by existing installations.
for(const [name,schema,ids,target] of [
  ['TechCode.json',1,platforms,'x64'],['TechCode-desktop.json',2,desktopPlatforms,'linux-uos-x64']
]){
  const data={schema,repository:repo,version,artifacts:Object.fromEntries(ids.map(id=>[id,artifacts[id]]))}
  manifest(data,target)
  const file=path.join(dir,name),tmp=file+'.'+process.pid+'.tmp'
  try{
    fs.writeFileSync(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
    fs.renameSync(tmp,file)
  }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
  console.log('Verified',ids.length,'signed archives for',name)
}
