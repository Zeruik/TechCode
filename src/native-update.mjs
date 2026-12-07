import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {buildId,sem} from './update-feed.mjs'

const exec=promisify(execFile)
export function linuxTarget(marker,release){
  const osId=/^ID=["']?([a-z0-9_-]+)["']?\s*$/im.exec(release)?.[1].toLowerCase()
  if(marker.trim()==='UOS Desktop V20 x86-64')return 'linux-uos-x64'
  if(marker.trim()==='Kylin Desktop V10 SP1 x86-64')return 'linux-kylin-x64'
  if(osId==='uos')return 'linux-uos-x64'
  if(osId==='kylin')return 'linux-kylin-x64'
  return 'linux-x64'
}
export function installedTarget(){
  if(buildId!=='linux-x64')return buildId
  const read=file=>{try{return fs.readFileSync(file,'utf8')}catch{return ''}}
  return linuxTarget(read('/usr/share/doc/techcode/desktop-target.txt').split('\n')[0],read('/etc/os-release'))
}
const macBinary='/Applications/TechCode.app/Contents/MacOS/TechCode'
const linuxBinary='/opt/TechCode/techcode'
const macPlist='/Applications/TechCode.app/Contents/Info.plist'
const output=async(cmd,args)=>(await exec(cmd,args,{cwd:'/',maxBuffer:1024*1024})).stdout.trim()

// The caller has checked the publisher signature, the version and the bytes. The
// platform installer owns the transaction and any administrator authentication.
export async function installNative(file,version,{platform=process.platform,run=output,macInstall}={}){
  if(!sem.test(version)||!path.isAbsolute(file))throw Error('更新文件无效。')
  if(platform==='linux'){
    const field=await run('/usr/bin/dpkg-deb',['-f',file,'Package'])
    const revision=await run('/usr/bin/dpkg-deb',['-f',file,'Version'])
    const arch=await run('/usr/bin/dpkg-deb',['-f',file,'Architecture'])
    if(field!=='techcode'||revision!==version||arch!=='amd64')throw Error('安装包信息与已验证的更新不符。')
    // pkcon -y also disables its interactive authentication. Ask the system's
    // graphical polkit agent first, then run this single local-file transaction.
    await run('/usr/bin/pkexec',['--disable-internal-agent','/usr/bin/pkcon','--noninteractive','--allow-untrusted','install-local',file])
    const status=await run('/usr/bin/dpkg-query',['-W','-f', '${Status}\t${Version}','techcode'])
    if(status!=='install ok installed\t'+version)throw Error('系统尚未完成安装，可重试。')
    return linuxBinary
  }
  if(platform!=='darwin')throw Error('不支持的系统架构。')
  const dir=await fs.promises.mkdtemp(path.join(os.tmpdir(),'techcode-image-'))
  let attached=false
  try{
    await run('/usr/bin/hdiutil',['attach','-readonly','-nobrowse','-mountpoint',dir,file])
    attached=true
    const pkg=path.join(dir,'TechCode.pkg')
    if(!(await fs.promises.lstat(pkg)).isFile())throw Error('磁盘映像中的安装包无效。')
    if(macInstall)await macInstall(pkg)
    else await run('/usr/bin/open',['-n','-W','-b','com.apple.installer',pkg])
    const read=key=>run('/usr/bin/plutil',['-extract',key,'raw','-o','-',macPlist])
    if(await read('CFBundleIdentifier')!=='app.techcode.desktop'||await read('CFBundleShortVersionString')!==version)throw Error('系统尚未完成安装，可重试。')
    return macBinary
  }finally{
    if(attached)await run('/usr/bin/hdiutil',['detach',dir]).catch(()=>{})
    await fs.promises.rmdir(dir).catch(()=>{})
  }
}
