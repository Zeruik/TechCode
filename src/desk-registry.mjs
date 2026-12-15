import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {inside} from './paths.mjs'
import {known,describe,requireOk,hash} from './desk-templates.mjs'
import {loadRecord,saveRecord,isId} from './desk-batch.mjs'

const file='registry.json'
const safeName=value=>{
  const n=typeof value==='string'?value.trim().normalize('NFC'):''
  requireOk(n&&n.length<=34&&!/[\x00-\x1f\u007f\u202a-\u202e\u2066-\u2069\\/:*?"<>|]|^\.+$|\.$/.test(n),'请填写简短的有效名称。')
  return n
}
const same=(a,b)=>a.normalize('NFKC').toLowerCase()===b.normalize('NFKC').toLowerCase()
export const shortcutName=name=>'TechCode · '+safeName(name)+'.lnk'
export const launchArg=id=>{
  requireOk(isId(id))
  return '--local-tool='+id
}
export function launchId(argv){
  const ids=argv.filter(t=>typeof t==='string'&&t.startsWith('--local-tool=')).map(t=>t.slice(13))
  return ids.length===0?null:ids.length===1&&isId(ids[0])?ids[0]:false
}
const stat=p=>fs.lstatSync(p,{throwIfNoEntry:false})

// Windows' create shortcut operation can silently replace an existing
// file. Build in a private directory, read back, then publish exclusively.
export function desktopShortcuts({desktop,exe,read,create,icon}){
  function folder(){
    const p=desktop()
    requireOk(path.isAbsolute(p)&&stat(p)?.isDirectory(),'无法使用桌面，请取消创建快捷方式。')
    return fs.realpathSync.native(p)
  }
  function owns(p,id){
    if(!stat(p)?.isFile()||stat(p).nlink!==1||stat(p).size>262144)return false
    const v=read(p)
    return path.resolve(v.target).toLowerCase()===path.resolve(exe).toLowerCase()&&v.args===launchArg(id)
  }
  const make=(app,replace)=>{
    const d=folder()
    const name=shortcutName(app.name),p=inside(d,name,true)
    const temporary=fs.mkdtempSync(path.join(d,'.techcode-'))
    const part=path.join(temporary,'start.lnk')
    try{
      const target=icon(app)
      const spec={target:exe,args:launchArg(app.id),icon:target,iconIndex:0,description:'TechCode · '+app.name,appUserModelId:'TechCode.Local.'+app.id}
      requireOk(create(part,spec)&&owns(part,app.id),'无法验证快捷方式。')
      if(replace&&stat(p)){
        requireOk(owns(p,app.id)&&hash(fs.readFileSync(p))===replace.sha,'原快捷方式已改变，已保留原文件。')
        // Preserve a backup until the new link is present and verified.
        const saved=path.join(temporary,'previous.lnk')
        fs.renameSync(p,saved)
        try{
          fs.copyFileSync(part,p,fs.constants.COPYFILE_EXCL)
          requireOk(owns(p,app.id))
        }catch(e){
          if(!stat(p))fs.copyFileSync(saved,p,fs.constants.COPYFILE_EXCL)
          throw e
        }
        fs.unlinkSync(saved)
      }else{
        requireOk(!stat(p),'桌面已有同名文件，请改名或取消创建快捷方式。')
        fs.copyFileSync(part,p,fs.constants.COPYFILE_EXCL)
      }
      requireOk(owns(p,app.id),'请核对桌面上的快捷方式。')
      return {name,sha:hash(fs.readFileSync(p))}
    }finally{
      try{fs.unlinkSync(part)}catch{}
      try{fs.rmdirSync(temporary)}catch{}
    }
  }
  function remove(id,link){
    const d=folder()
    const p=inside(d,link.name,true)
    if(!stat(p))return true
    if(!owns(p,id)||hash(fs.readFileSync(p))!==link.sha)return false
    fs.unlinkSync(p)
    return true
  }
  function present(id,link){
    const p=inside(folder(),link.name,true)
    if(!stat(p))return false
    requireOk(owns(p,id)&&hash(fs.readFileSync(p))===link.sha,'原快捷方式已改变，已保留原文件。')
    return true
  }
  return {make,remove,present}
}

function validSpec(s){
  return s&&Number.isSafeInteger(s.generation)&&s.generation>0&&Number.isSafeInteger(s.created)&&
    typeof s.removed==='boolean'&&(!s.prior||known(s.prior.kind)&&known(s.prior.icon)&&safeName(s.prior.name)===s.prior.name)&&
    isId(s.id)&&isId(s.rev)&&known(s.kind)&&known(s.icon)&&s.schema===1&&s.scope==='selected-folder'&&
    s.output==='new-files'&&safeName(s.name)===s.name&&(!s.link||s.link.name===shortcutName(s.name)&&/^[a-f0-9]{64}$/.test(s.link.sha))
}
const summary=({id,kind,name,icon,rev,created,link,generation,removed,prior})=>
  ({...describe(kind),id,name,icon,rev,created,generation,removed:!!removed,shortcut:!!link,previous:prior||null})

export class LocalTools{
  constructor({dir,shortcuts,busy=()=>false}){
    this.dir=dir
    this.shortcuts=shortcuts
    this.busy=busy
    if(!stat(dir))fs.mkdirSync(dir,{mode:0o700})
    requireOk(stat(dir).isDirectory())
    const data=loadRecord(dir,file)||{schema:1,apps:[]}
    requireOk(data.schema===1&&Array.isArray(data.apps)&&data.apps.length<=96&&data.apps.every(validSpec)&&
      new Set(data.apps.map(r=>r.id)).size===data.apps.length,'快应用清单无法验证。')
    this.apps=data.apps
  }
  list(){return this.apps.map(summary)}
  open(id){
    const app=this.apps.find(v=>v.id===id)
    requireOk(app&&!app.removed&&validSpec(app),'此快应用已停用或移除。')
    return summary(app)
  }
  update(request){
    const {id,rev,intent}=request
    const prior=this.apps.find(v=>v.id===id)
    if(intent==='create')requireOk(!id&&!prior&&this.apps.length<96,'请先整理快应用，最多保留 96 个。')
    else requireOk(isId(id)&&prior&&prior.rev===rev&&!this.busy(id),'快应用正在使用或已改变，请关闭并刷新。')
    const remove=intent==='remove'
    const back=intent==='rollback'
    requireOk(['create','update','restore','remove','rollback'].includes(intent)&&
      (intent==='restore'?prior?.removed:!prior?.removed)&&(!back||prior?.prior)&&request.confirmed===true)
    const next=remove?prior:back?prior.prior:request
    const kind=next.kind,name=safeName(next.name),icon=next.icon
    requireOk(known(kind)&&known(icon))
    if(!remove)requireOk(!this.apps.some(r=>r.id!==id&&!r.removed&&same(r.name,name)),'已有同名快应用，请更换名称。')
    if(prior&&kind!==prior.kind)requireOk(request.acceptKind===kind,'请确认新的读取范围和输出方式。')
    const item={...describe(kind),icon,name,created:prior?.created||Date.now(),generation:(prior?.generation||0)+1,
      id:id||randomUUID(),rev:randomUUID(),removed:remove,link:null,
      prior:remove||intent==='restore'?prior?.prior:prior?{name:prior.name,kind:prior.kind,icon:prior.icon}:undefined}
    const link=prior?.link
    const desired=!remove&&request.shortcut===true
    const sameFile=!!link&&same(link.name,shortcutName(name))
    const keep=desired&&sameFile&&prior.icon===icon&&name===prior.name&&this.shortcuts.present(item.id,link)
    if(keep)item.link=link
    else if(desired){
      try{item.link=this.shortcuts.make(item,sameFile?link:null)}
      catch(e){
        if(!e.code&&/[\u4e00-\u9fa5]/.test(e.message))throw e
        throw Error('快捷方式创建失败，请改名或取消勾选。')
      }
    }
    const updated=[item,...this.apps.filter(v=>v.id!==item.id)]
    try{saveRecord(this.dir,file,{schema:1,apps:updated})}
    catch{
      if(item.link&&!keep)try{
        if(sameFile)this.shortcuts.make(prior,item.link)
        else this.shortcuts.remove(item.id,item.link)
      }catch{}
      throw Error('清单保存失败，原版本保持不变。请检查磁盘空间。')
    }
    this.apps=updated
    let retained=false
    if(link&&(!desired||!sameFile)){
      try{retained=!this.shortcuts.remove(item.id,link)}catch{retained=true}
    }
    return {...summary(item),retained}
  }
}
