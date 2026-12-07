// Run only on disposable release runners. Bootstrap the real 2.2.1 installation,
// then exercise the new package transaction with system authorization supplied by CI.
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
import {installNative,installedTarget} from '../src/native-update.mjs'
import {buildId,filename,linuxVariants,repo,verifyRelease} from '../src/update-feed.mjs'
import {digest} from '../src/update.mjs'
import {version} from '../src/team.mjs'
const exec=promisify(execFile)
if(process.env.GITHUB_ACTIONS!=='true')throw Error('Requires disposable GitHub Actions runner')
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'techcode-upgrade-'))
const old='2.2.1',mac=process.platform==='darwin'
async function bootstrap(target){
  const name=filename(old,target),file=path.join(tmp,name)
  const url='https://github.com/'+repo+'/releases/download/v'+old+'/'+name
  for(const suffix of ['', '.sig'])
    await exec('curl',['--fail','--silent','--show-error','--location','--retry','3','--proto','=https','--proto-redir','=https','-o',file+suffix,url+suffix])
  const sig=(await fs.readFile(file+'.sig','utf8')).trim()
  assert(verifyRelease(old,digest(file),sig,undefined,buildId))
  if(mac){
    const mount=path.join(tmp,'old')
    await fs.mkdir(mount)
    await exec('hdiutil',['attach','-nobrowse','-readonly','-mountpoint',mount,file])
    try{await exec('sudo',['ditto',path.join(mount,'TechCode.app'),'/Applications/TechCode.app'])}
    finally{await exec('hdiutil',['detach',mount])}
  }else await exec('sudo',['dpkg','-i',file])
}
for(const target of mac?[buildId]:[buildId,...linuxVariants]){
  await bootstrap(target)
  if(!mac)assert.equal(installedTarget(),target)
  const name=filename(version,target)
  const file=path.join(tmp,name)
  await fs.copyFile(path.resolve('out',name),file)
  const result=await installNative(file,version,{
    run:async(cmd,args)=>{
      if(cmd==='/usr/bin/pkexec')return (await exec('/usr/bin/sudo',[cmd,...args],{cwd:'/',maxBuffer:1024*1024})).stdout.trim()
      return (await exec(cmd,args,{cwd:'/',maxBuffer:1024*1024})).stdout.trim()
    },
    macInstall:pkg=>exec('/usr/bin/sudo',['/usr/sbin/installer','-pkg',pkg,'-target','/'])
  })
  assert((await fs.stat(result)).isFile())
  if(!mac)assert.equal(installedTarget(),target)
  console.log(target,old,'->',version,'installed and verified')
}
await fs.rm(tmp,{recursive:true,force:true})
