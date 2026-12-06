import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {providers,validateModel,validateKey,hasSecret} from './providers.mjs'
import {inside,safeProject} from './paths.mjs'

export function read(file,def){
  if(!fs.existsSync(file))return def
  return JSON.parse(fs.readFileSync(file,'utf8'))
}
export function put(file,obj){
  fs.mkdirSync(path.dirname(file),{recursive:true})
  const tmp=file+'.tmp'
  fs.writeFileSync(tmp,JSON.stringify(obj),{mode:0o600})
  fs.renameSync(tmp,file)
}
export class Vault{
  constructor(data,protect){
    this.file=path.join(data,'vault.json')
    this.protect=protect
    this.once=new Map()
  }
  async key(id){
    if(id==='local')return ''
    if(this.once.has(id))return this.once.get(id)
    const ciphertext=read(this.file,{})[id]
    if(!ciphertext)throw Error('请在「模型连接」中填写此服务的 API 密钥。')
    try{
      const {result}=await this.protect.decryptStringAsync(Buffer.from(ciphertext,'base64'))
      const data=JSON.parse(result)
      if(data.id!==id)throw Error()
      validateKey(id,data.key)
      return data.key
    }catch{throw Error('当前 Windows 账户无法解密密钥，请重新填写。')}
  }
  async set(id,key,remember=true){
    validateKey(id,key)
    if(!remember){this.remove(id);this.once.set(id,key);return}
    if(!await this.protect.isAsyncEncryptionAvailable())throw Error('Windows 密钥保护暂时不可用，未保存密钥。')
    const bytes=await this.protect.encryptStringAsync(JSON.stringify({id,key}))
    put(this.file,{...read(this.file,{}),[id]:bytes.toString('base64')})
    this.once.delete(id)
  }
  remove(id){
    const data=read(this.file,{})
    delete data[id]
    put(this.file,data)
    this.once.delete(id)
  }
  status(){
    const data=read(this.file,{})
    return Object.fromEntries(['openai','deepseek'].map(id=>[id,this.once.has(id)?'session':data[id]?'stored':false]))
  }
}

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
// Snapshot foreground choices independently of turns (including /plan and scheduled turns).
function choices(p){
  const model=p.models[p.provider],k=p.provider+'/'+model
  return {model,mode:p.mode,access:p.access,effort:p.effort?.[k],team:p.teams?.[k],lead:p.lead}
}
export class Store{
  constructor(dir,firstProject){
    this.file=path.join(dir,'preferences.json')
    this.loose=path.join(path.dirname(firstProject),'Chats')
    this.fresh=!fs.existsSync(this.file)
    this.base=path.join(dir,'chats')
    fs.mkdirSync(this.base,{recursive:true})
    this.prefs=read(this.file,{
      theme:'light',project:firstProject,projects:[firstProject],chat:null,
      provider:'local',models:Object.fromEntries(Object.entries(providers).map(([k,v])=>[k,v.models[0]])),mode:'review'
    })
    this.prefs={parallel:50,effort:{},autoModels:true,extraRoots:[],...this.prefs}
    if(!this.prefs.parallelCustom)this.prefs.parallel=50
    this.history=new Map()
    for(const f of fs.readdirSync(this.base,{withFileTypes:true})){
      if(!f.isDirectory()||!uuid.test(f.name))continue
      const c=this.get(f.name)
      if(!c)continue
      if (['running','queued'].includes(c.turns.at(-1)?.status)){
        const t=c.turns.at(-1)
        t.status='stopped'
        for(const child of t.workers||[])if(['queued','running','approval'].includes(child.status))child.status='stopped'
        this.save(c)
      }
      this.index(c)
    }
    if(this.prefs.chat&&!this.history.has(this.prefs.chat))this.prefs.chat=null
  }
  dir(id){
    if(!uuid.test(id))throw Error('对话编号无效。')
    return inside(this.base,id,true)
  }
  get(id){return id?read(path.join(this.dir(id),'chat.json'),null):null}
  index(c){const {id,title,provider,project,pinned,updated,standalone}=c;this.history.set(id,{id,title,provider,project,pinned,updated,standalone})}
  workspace(){
    const dir=this.loose
    if(!fs.existsSync(dir))fs.mkdirSync(dir)
    const root=inside(dir,randomUUID(),true)
    fs.mkdirSync(root)
    return root
  }
  newChat(){
    const p=this.prefs
    const reuse=!p.chat&&p.standalone&&fs.existsSync(p.project)&&!fs.readdirSync(inside(p.project,'.')).length&&![...this.history.values()].some(c=>c.project===p.project)
    this.change({chat:null,project:reuse?p.project:this.workspace(),standalone:true,access:'ask',mode:'review'})
  }
  rememberOptions(c=this.get(this.prefs.chat)){
    if(c&&c.id===this.prefs.chat){c.options=choices(this.prefs);this.save(c)}
  }
  save(c){put(path.join(this.dir(c.id),'chat.json'),c);this.index(c)}
  change(data){
    const prefs={...this.prefs,...data}
    put(this.file,prefs)
    this.prefs=prefs
  }
  project(root){
    root=fs.realpathSync.native(root)
    safeProject(root)
    if(!/^[a-z]:\\/i.test(root)||root.length<4||!fs.statSync(root).isDirectory())throw Error('请选择本机磁盘上的项目文件夹。')
    const projects=[root,...this.prefs.projects.filter(p=>p!==root)]
    if(path.dirname(root).toLowerCase()===this.loose.toLowerCase()&&uuid.test(path.basename(root)))throw Error('此目录属于独立对话，请从对话菜单选择加入项目。')
    this.change({project:root,projects,chat:null,standalone:false,access:'default'})
  }
  select(id,model){
    validateModel(id,model)
    if(id!==this.prefs.provider){
      if(this.prefs.chat&&this.prefs.standalone)this.newChat()
      else this.change({access:'default'})
    }
    this.change({...(model!==this.prefs.models[id]&&this.prefs.access==='full'?{access:'ask'}:{}),provider:id,models:{...this.prefs.models,[id]:model},chat:id===this.prefs.provider?this.prefs.chat:null})
  }
  open(id){
    const chat=this.get(id)
    if(!chat)throw Error('无法读取此对话。')
    const saved=chat.options||chat.turns.findLast(t=>!t.timer)||chat.turns.at(-1)
    const {provider,project,standalone=false}=chat,{model}=saved,k=provider+'/'+model
    safeProject(project)
    const projects=standalone||this.prefs.projects.includes(project)?this.prefs.projects:[project,...this.prefs.projects]
    this.change({chat:id,provider,project,projects,standalone,mode:saved.mode,access:chat.options?.access||'default',
      lead:saved.lead,effort:{...this.prefs.effort,[k]:saved.effort},teams:{...this.prefs.teams,[k]:saved.team},models:{...this.prefs.models,[provider]:model}})
  }
  branch(id,turn){
    const prior=this.get(id),index=prior?.turns.findIndex(t=>t.id===turn)
    if(!prior||index<0||prior.turns[index].status!=='done')throw Error('请从已完成的回复创建分支。')
    const c={id:randomUUID(),title:prior.title.slice(0,80)+' · 分支',updated:Date.now(),provider:prior.provider,project:prior.project,standalone:prior.standalone,
      fork:{chat:id,turn},turns:prior.turns.slice(0,index+1)}
    this.save(c);this.open(c.id)
  }
  begin(prompt,files,extras={},background=null){
    const {project,chat,provider,mode,models}=background||this.prefs
    const model=validateModel(provider,models[provider])
    safeProject(project)
    inside(project,'.')
    if(typeof prompt!=='string'||!prompt.trim()||prompt.length>64000)throw Error('请填写任务描述，最多 64,000 字符。')
    if(hasSecret(prompt))throw Error('消息中可能含有 API 密钥，未发送。请在「模型连接」中单独填写。')
    if(!Array.isArray(files)||files.length>16)throw Error('每次最多引用 16 个文件。')
    for(const f of files)if(!fs.statSync(inside(project,f)).isFile())throw Error('引用的文件已不可用。')
    const c=this.get(chat)||{id:randomUUID(),titleSource:extras.timer?'schedule':this.prefs.autoTitles===false?'original':'pending',title:prompt.trim().split('\n')[0].slice(0,64),project,provider,turns:[]}
    if(provider!==c.provider||project!==c.project)throw Error('请新建对话，项目和服务商之间不会自动共享历史。')
    if(background?.consume)c.followups.shift()
    else if(c.followups?.length)c.paused=true
    if(!chat)c.standalone=background?path.dirname(project)===this.loose:!!this.prefs.standalone
    if(!background)c.options=choices(this.prefs)
    c.forceCompact=false
    c.updated=Date.now()
    const plan=/^\/(?:plan|规划)(?:\s|$)/i.test(prompt.trim())
    c.turns.push({...extras,prompt,files,model,mode:plan?'read':mode,plan,id:randomUUID(),at:c.updated,status:'queued',items:[]})
    this.save(c)
    if(!background)this.change({chat:c.id})
    return c
  }
}
