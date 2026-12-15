import path from 'node:path'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'

// Keep user work beside the installation, outside both resources and Source.
// Project is created at runtime, so it isn't in the installer's removal log.
export function defaultProject(root){
  return path.join(fs.realpathSync.native(root),'Project')
}
export function prepareProject(folder){
  const stat=fs.lstatSync(folder,{throwIfNoEntry:false})
  if(stat&&(!stat.isDirectory()||stat.isSymbolicLink()))throw Error('默认项目位置已被占用。')
  if(!stat)fs.mkdirSync(folder)
  const resolved=fs.realpathSync.native(folder)
  if(resolved.toLowerCase()!==folder.toLowerCase())throw Error('默认项目路径已更改。')
  return resolved
}

// The encrypted vault and Electron's "Local State" must move together.
// Use a same-volume rename. Never merge databases from different profiles.
export function profileDirectory(base){
  const dir=path.join(base,'TechCode')
  const legacy=path.join(base,'ClaudeCodeCodex')
  const stat=p=>fs.lstatSync(p,{throwIfNoEntry:false})
  const recognized=p=>['preferences.json','vault.json','pet.json','chats'].some(k=>fs.existsSync(path.join(p,k)))
  const current=stat(dir),old=stat(legacy)
  if(current){
    if(!current.isDirectory()||current.isSymbolicLink())throw Error('TechCode 的数据路径已被占用。')
    if(old&&recognized(legacy)&&!recognized(dir))throw Error('新旧数据目录同时存在，请检查 TechCode 用户目录。')
    return dir
  }
  if(old&&recognized(legacy)){
    if(!old.isDirectory()||old.isSymbolicLink())throw Error('请检查旧版用户目录。')
    fs.renameSync(legacy,dir)
  }else fs.mkdirSync(dir,{recursive:true})
  return dir
}

export function protect(folder){
  if(process.platform!=='win32'){fs.chmodSync(folder,0o700);return}
  const bin=n=>path.join(process.env.SystemRoot,'System32',n+'.exe')
  const run=(n,args)=>execFileSync(bin(n),args,{windowsHide:true,encoding:'utf8',timeout:12000})
  const sid=run('whoami',['/user','/fo','csv','/nh']).match(/S-1-[\d-]+/)?.[0]
  if(!sid)throw Error('无法验证 Windows 账户。')
  run('icacls',[folder,'/inheritance:r','/grant:r','*'+sid+':(OI)(CI)F','*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F','/Q'])
}
export function installData(root,base){
  const dest=path.join(fs.realpathSync.native(root),'Data')
  if(fs.existsSync(dest)){
    prepareProject(dest)
    if(!fs.existsSync(path.join(dest,'.techcode-data')))throw Error('Data 文件夹已存在，请检查其内容。')
    return dest
  }
  const legacy=process.platform==='win32'&&['TechCode','ClaudeCodeCodex'].map(n=>path.join(base,n)).find(d=>fs.existsSync(path.join(d,'preferences.json'))||fs.existsSync(path.join(d,'vault.json')))
  const stage=dest+'-'+randomUUID()
  fs.mkdirSync(stage,{mode:0o700})
  protect(stage)
  if(legacy){
    // Only application state is needed. Never transfer Electron caches or lockfiles.
    prepareProject(legacy)
    const copy=(src,dst)=>{
      const stat=fs.lstatSync(src)
      if(stat.isSymbolicLink())throw Error('不支持迁移链接。')
      if(stat.isDirectory()){
        fs.mkdirSync(dst)
        for(const f of fs.readdirSync(src))copy(path.join(src,f),path.join(dst,f))
      }else{
        const bytes=fs.readFileSync(src)
        fs.writeFileSync(dst,bytes,{flag:'wx'})
        if(!bytes.equals(fs.readFileSync(dst)))throw Error('迁移校验失败。')
      }
    }
    for(const name of ['Local State','vault.json','preferences.json','note-privacy','pet.json','catalog.json','chats','usage.json','schedules.json']){
      const from=path.join(legacy,name)
      if(fs.existsSync(from))copy(from,path.join(stage,name))
    }
  }
  fs.writeFileSync(path.join(stage,'.techcode-data'),'TechCode\n')
  fs.renameSync(stage,dest)
  return dest
}
