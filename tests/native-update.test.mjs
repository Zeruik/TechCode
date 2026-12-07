import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {generateKeyPairSync,sign,createHash} from 'node:crypto'
import {linuxTarget,installNative} from '../src/native-update.mjs'
import {desktopPlatforms,manifest,payload,filename,repo} from '../src/update-feed.mjs'
import {Updates} from '../src/update.mjs'
import {client} from '../src/update-network.mjs'

test('Select the installed Linux edition and detect it after a generic legacy upgrade',()=>{
  assert.equal(linuxTarget('','ID="uos"\n'),'linux-uos-x64')
  assert.equal(linuxTarget('','NAME=Kylin\nID=kylin'),'linux-kylin-x64')
  assert.equal(linuxTarget('','ID=ubuntu\nID_LIKE=debian'),'linux-x64')
  assert.equal(linuxTarget('Kylin Desktop V10 SP1 x86-64','ID=uos'),'linux-kylin-x64')
})
test('Desktop feed and offline cache bind each edition to its own signed bytes',async t=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519')
  const key=publicKey.export({format:'der',type:'spki'}).toString('base64')
  const bytes=Buffer.alloc(8*1024*1024),sha=createHash('sha256').update(bytes).digest('hex')
  const v='2.3.0',f={schema:2,repository:repo,version:v,artifacts:{}}
  for(const id of desktopPlatforms)f.artifacts[id]={size:bytes.length,sha256:sha,signature:sign(null,payload(v,sha,id),privateKey).toString('base64')}
  for(const target of ['linux-uos-x64','linux-kylin-x64']){
    const meta=manifest(f,target,key)
    assert.equal(meta.name,filename(v,target))
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'update-edition-'))
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
    const u=new Updates(dir,'2.2.1',()=>{},null,{key,target})
    u.metadata=async()=>({...meta,source:'feed'})
    const urls=[]
    t.mock.method(globalThis,'fetch',async url=>{urls.push(url);return new Response(bytes)})
    u.configure({download:true});await u.check()
    assert.equal(urls.pop(),'https://github.com/'+repo+'/releases/download/v'+v+'/'+meta.name)
    const next=new Updates(dir,'2.2.1',()=>{},null,{key,target})
    assert.equal(path.basename(next.installer()),meta.name)
    assert(!new Updates(dir,'2.2.1',()=>{},null,{key,target:'linux-x64'}).view().ready)
    const api=await client(null,target)
    await assert.rejects(api({version:v,target:'linux-x64'}))
    t.mock.restoreAll()
  }
  const swapped=structuredClone(f)
  swapped.artifacts['linux-uos-x64']=f.artifacts['linux-kylin-x64']
  assert.throws(()=>manifest(swapped,'linux-uos-x64',key),/签名/)
  assert.throws(()=>manifest(f,'linux-x64',key),/格式/)
})
test('Linux relaunch requires a completed package transaction and the exact installed version',async()=>{
  const file=path.resolve('Downloads','TechCode file.deb'),v='2.3.0'
  const calls=[]
  let installed='install ok installed\t2.2.1',cancel=false
  const run=async(cmd,args)=>{
    calls.push([cmd,args])
    if(cmd.endsWith('/dpkg-deb'))return {Package:'techcode',Version:v,Architecture:'amd64'}[args.at(-1)]
    if(cmd.endsWith('/pkexec')){if(cancel)throw Error('cancelled');return ''}
    return installed
  }
  const install=()=>installNative(file,v,{platform:'linux',run})
  await assert.rejects(install(),/尚未完成/)
  installed='install ok installed\t'+v
  assert.equal(await install(),'/opt/TechCode/techcode')
  assert.deepEqual(calls.find(([cmd])=>cmd.endsWith('/pkexec'))[1].slice(-2),['install-local',file])
  cancel=true
  await assert.rejects(install(),/cancelled/)
})
test('macOS mounts read-only, opens Installer, detaches on cancellation and checks installed version',async()=>{
  const file=path.resolve('Downloads','TechCode.dmg'),v='2.3.0'
  let mount='',installed='2.2.1',launches=0
  const run=async(cmd,args)=>{
    if(args[0]==='attach'){
      assert(args.includes('-readonly'));mount=args.at(-2)
      fs.writeFileSync(path.join(mount,'TechCode.pkg'),'fixture')
    }else if(args[0]==='detach')fs.unlinkSync(path.join(mount,'TechCode.pkg'))
    else if(cmd.endsWith('/open')){assert.deepEqual(args,['-n','-W','-b','com.apple.installer',path.join(mount,'TechCode.pkg')]);launches++}
    else return args[1]==='CFBundleIdentifier'?'app.techcode.desktop':installed
  }
  const install=()=>installNative(file,v,{platform:'darwin',run})
  await assert.rejects(install(),/尚未完成/)
  assert(!fs.existsSync(mount))
  installed=v;assert.match(await install(),/TechCode.app/);assert.equal(launches,2)
})
