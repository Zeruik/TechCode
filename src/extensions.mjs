import {reservedExpression} from './expression.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import {parse as yaml} from 'yaml'
import {parse as toml} from 'smol-toml'
import {parse as jsonc} from 'jsonc-parser'
import {hasSecret,redact} from './providers.mjs'
import {safeProject} from './paths.mjs'

const hash=text=>createHash('sha256').update(text).digest('hex')
export const sensitive=s=>hasSecret(s)||/(?:github_pat_|gh[pousr]_|xox[baprs]-|key_)[\w-]{14,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{35}|-----BEGIN [\w ]*PRIVATE KEY-----|\beyJ[\w-]{10,}\.[\w-]+\.[\w-]+|https?:\/\/[^/\s@]+@|\b(?:api[-_]?key|token|secret|password|passwd|authorization)["']?\s*[:=]\s*["']?[\w+/.=-]{8,}|\bbearer\s+[\w+/.=-]{8,}/i.test(s)
const clean=(s,n=80)=>sensitive(s)?'已隐藏':redact(String(s||'')).replace(/\s+/g,' ').trim().slice(0,n)
function plainPath(file){
  if(!path.isAbsolute(file)||/^[/\\]{2}/.test(file)||sensitive(file))return false
  try{safeProject(file);return !path.relative(fs.realpathSync.native(file),file)}catch{return false}
}
function fileText(file,limit=320000){
  if(!plainPath(file))return null
  try{
    const s=fs.lstatSync(file)
    return s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=limit?fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''):null
  }catch{return null}
}
const join=path.join
function directories(p){
  if(!plainPath(p))return []
  try{return fs.readdirSync(p,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&e.name!=='node_modules'&&e.name!=='.git').slice(0,160).map(d=>join(p,d.name))}
  catch{return []}
}
function parseFile(file){
  const body=fileText(file,1800000)
  if(!body)return {}
  try{
    if(file.endsWith('.toml'))return toml(body)
    const errors=[],o=jsonc(body,errors,{allowTrailingComma:true})
    return errors.length?{}:(o||{})
  }catch{return {}}
}
function relative(root,rel){
  if(typeof rel!=='string'||!rel||/[:\0]|^[/\\]|\.\./.test(rel))return null
  return path.resolve(root,rel)
}
const suffix=(p,f)=>p.toLowerCase().endsWith(f)
function executable(name,root){
  if(process.platform!=='win32'){
    const paths=name.includes('/')?[path.isAbsolute(name)?name:relative(root,name)]:
      (process.env.PATH||'').split(':').filter(path.isAbsolute).map(dir=>join(dir,name))
    return paths.find(f=>{try{return f&&plainPath(f)&&fs.statSync(f).isFile()&&(fs.statSync(f).mode&0o111)}catch{return false}})
  }
  const id=name.replace(/\.exe$/i,'')
  if(/^[\w.-]+$/.test(id)){
    const roots=[...(process.env.PATH||'').split(';'),join(os.homedir(),'.local','bin'),join(process.env.LOCALAPPDATA,'hermes','node')]
    const candidates=roots.filter(p=>/^[a-z]:[\\/]/i.test(p)).map(p=>join(p,id+'.exe'))
    return candidates.find(p=>plainPath(p)&&fs.statSync(p).isFile())
  }
  const full=path.isAbsolute(name)?path.normalize(name):relative(root,name)
  if(full&&suffix(full,'.exe')&&plainPath(full)&&fs.statSync(full).isFile())return full
}
function mcpConfig(row,root,project){
  const disabled=message=>({reason:message})
  if(row.disabled||row.enabled===false)return disabled('来源配置已禁用')
  if(row.url||row.transport?.url){
    try{
      const u=new URL(row.url||row.transport.url)
      if(!['127.0.0.1','[::1]'].includes(u.hostname)||u.protocol!=='http:'||u.username||u.password||u.search||u.hash||sensitive(decodeURIComponent(u.href)))return disabled('只接入本机 MCP 服务')
      if(row.headers||row.http_headers||row.env_http_headers||row.bearer_token_env_var)return disabled('需要单独授权，未导入凭据')
      return {config:{type:row.type==='sse'?'sse':'http',url:u.href,alwaysLoad:true},startup:u.href}
    }catch{return disabled('无法识别服务地址')}
  }
  if(!row.command||typeof row.command!=='string'||!(row.args||[]).every?.(a=>typeof a==='string'))return disabled('需要来源应用的运行环境')
  if(Object.keys(row.env||{}).length||row.env_vars?.length||row.envFile)return disabled('依赖环境配置，未导入变量或凭据')
  const expand=s=>s.replace(/\$\{(TECHCODE_PLUGIN_ROOT|TECHCODE_PROJECT_DIR|CLAUDE_PLUGIN_ROOT|CODEX_PLUGIN_ROOT|workspaceFolder|CLAUDE_PROJECT_DIR)\}/g,
    (_,k)=>k.endsWith('ROOT')?root:project)
  const name=expand(row.command)
  const args=(row.args||[]).map(expand)
  if([name,...args].some(s=>sensitive(s)||/\$\{|api[-_]?key|token|secret|auth(ori(z|s)ation)?[= :]|pass(word|wd)|bearer |[\0-\x1f]|[\u202A-\u202E\u2066-\u2069]/i.test(s))||
    (row.cwd&&path.resolve(project,expand(row.cwd)).toLowerCase()!==project.toLowerCase()))return disabled('需要凭据、额外目录或专用参数')
  let exe=executable(name,root)
  if(!exe&&/^npx(\.cmd)?$/i.test(name)){
    const node=executable('node',root)
    const npx=node&&join(path.dirname(node),'node_modules','npm','bin','npx-cli.js')
    if(npx&&plainPath(npx)){exe=node;args.unshift(npx)}
  }
  if(!exe)return disabled('找不到可执行文件，请安装依赖或改用绝对路径')
  const startup=JSON.stringify([exe,...args])
  if(startup.length>1100)return disabled('命令过长，无法完整预览')
  return {startup,config:{type:'stdio',command:exe,args,alwaysLoad:true,timeout:120000,
    env:{ANTHROPIC_API_KEY:'',ANTHROPIC_BASE_URL:'',OPENAI_API_KEY:'',DEEPSEEK_API_KEY:''}}}
}

// Inspect known layouts only. No packages, shell snippets, hooks or dependencies run at scan time.
let builtinCache
export function bundledSkills(){
  return builtinCache??=(typeof TECHCODE_SKILLS==='undefined'?[]:TECHCODE_SKILLS).map(body=>{
    const {name,description}=yaml(body.split('---')[1]),file='techcode://skills/'+name
    const id=hash(file.toLowerCase()+':skill:'+name+'\n'+hash(body)).slice(0,32)
    return {kind:'skill',source:'TechCode · Built-in',builtin:true,name,file,description,body,id}
  })
}
export function discover(project,extras=[],home=os.homedir(),shared){
  const rows=[],files=new Set(),visited=new Set()
  function add(row,digest=''){
    const name=clean(row.name),key=row.file.toLowerCase()+':'+row.kind+':'+name
    if(!name||files.has(key)||rows.length>=1200||hasSecret(row.file))return
    files.add(key)
    const id=hash(key+'\n'+digest).slice(0,32)
    rows.push({...row,name,id})
  }
  function skill(file,source){
    const body=fileText(file)
    if(!body)return
    let front={}
    const match=/^---[^\S\r\n]*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/.exec(body)
    if(match)try{front=yaml(match[1],{maxAliasCount:0,logLevel:'silent'})||{}}catch{}
    const name=front.name||path.basename(path.dirname(file))
    const reason=reservedExpression(clean(name))?'与内置表达设置重名，请更换技能名。':sensitive(body)?'可能包含密钥，已停用':/[\0\ufffd\u202a-\u202e\u2066-\u2069]/.test(body)?'技能含疑似凭据、隐藏字符或无效文本，不能审核。':body.length>56000?'技能文档过长，暂不加载':''
    add({kind:'skill',source,file,name,description:reason||clean(front.description,280),reason,body:reason?'':body},hash(body))
  }
  function skillDir(p,source,depth=2){
    if(visited.has(p)||visited.size>2000||!plainPath(p))return
    visited.add(p)
    const file=join(p,'SKILL.md')
    if(fs.existsSync(file)){skill(file,source);return}
    if(depth>0)for(const child of directories(p))skillDir(child,source,depth-1)
  }
  function servers(config,file,source,root){
    if(!config||typeof config!=='object')return
    for(const [name,value] of Object.entries(config).slice(0,120)){
      if(!value||typeof value!=='object'||sensitive(name))continue
      let prepared
      try{prepared=mcpConfig(value,root,project)}catch{prepared={reason:'配置不受支持'}}
      add({kind:'mcp',source,file,name,...prepared,description:prepared.reason||prepared.startup},JSON.stringify(prepared))
    }
  }
  function mcp(file,source,root){
    const data=parseFile(file)
    servers(data.mcpServers||data.mcp_servers||data.servers,file,source,root)
  }
  function plugin(p,scope){
    const file=['.techcode-plugin/plugin.json','.codex-plugin/plugin.json','.claude-plugin/plugin.json','.cursor-plugin/plugin.json'].map(f=>join(p,f)).find(plainPath)
    if(!file)return false
    const meta=parseFile(file)
    const name=clean(meta.name||path.basename(p))
    const source=scope+' · '+name
    const start=rows.length
    skillDir(join(p,'skills'),source)
    for(const s of [].concat(meta.skills||[])){
      const dir=relative(p,s)
      if(dir&&suffix(dir,'.md'))skill(dir,source)
      else if(dir)skillDir(dir,source)
    }
    mcp(join(p,'.mcp.json'),source,p)
    for(const item of [].concat(meta.mcpServers||[])){
      if(typeof item==='object')servers(item?.mcpServers||item,file,source,p)
      else {const dest=relative(p,item);if(dest)mcp(dest,source,p)}
    }
    const children=rows.slice(start).map(r=>r.id),count=children.length
    add({kind:'plugin',source:scope,name,file,link:source,description:clean(meta.description,200),version:clean(meta.version,36),
      reason:count?'':'需要来源应用的专用能力',count,children},JSON.stringify(children))
    return true
  }
  function known(base,scope){
    const types={'.techcode':'TechCode','.dsh':'DeepSeek Harness','.claude':'兼容目录','.codex':'Codex','.agents':'Agents','.cursor':'Cursor','.github':'GitHub','.gemini':'Gemini','.windsurf':'Windsurf'}
    for(const [d,label] of Object.entries(types)){
      const root=join(base,d),source=scope+' · '+label
      skillDir(join(root,'skills'),source)
      const names=['mcp.json',...(d==='.codex'?['config.toml']:[]),...(d==='.gemini'?['settings.json']:[])]
      for(const f of names)mcp(join(root,f),source,base)
      const folder=join(root,'plugins')
      for(const sub of directories(folder)){
        if(path.basename(sub)==='cache'){
          for(const market of directories(sub))for(const unit of directories(market)){
            const versions=directories(unit).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))
            versions.some(v=>plugin(v,source))
          }
        }else plugin(sub,source)
      }
    }
    mcp(join(base,'.mcp.json'),scope,base)
    mcp(join(base,'.vscode','mcp.json'),scope+' · VS Code',base)
  }
  // With no home, inspect only the chosen import directory.
  if(home!==null){
    if(shared){
      rows.push(...bundledSkills())
      skillDir(shared,'TechCode')
      for(const root of directories(shared))if(/^import-[0-9a-f]{16}$/.test(path.basename(root)))mcp(join(root,'mcp.json'),'TechCode',root)
    }
    known(project,'项目')
    if(!plugin(project,'项目'))skill(join(project,'SKILL.md'),'项目')
    known(home,'用户')
    const file=join(home,'.claude.json'),cfg=parseFile(file)
    servers(cfg.mcpServers,file,'用户 · 兼容目录',home)
    const rec=Object.entries(cfg.projects||{}).find(([p])=>p.replaceAll('/','\\').toLowerCase()===project.toLowerCase())
    servers(rec?.[1]?.mcpServers,file,'项目 · 兼容目录',project)
  }
  for(const dir of extras.slice(0,12))if(plainPath(dir)){
    if(plugin(dir,'自定义'))continue
    mcp(join(dir,'.mcp.json'),'自定义',dir);mcp(join(dir,'mcp.json'),'自定义',dir)
    for(const p of directories(dir))plugin(p,'自定义')
    skillDir(dir,'自定义',2)
  }
  return rows
}
export function publicRows(rows){return rows.map(({config,body,...rest})=>rest)}
export function selectExtensions(rows,ids,mode){
  if(!Array.isArray(ids)||ids.length>6)throw Error('每轮最多选择 6 个扩展。')
  const skills=[],services=[],mcpServers={},extensions=[]
  for(const id of new Set(ids)){
    const row=rows.find(x=>x.id===id)
    if(!row||row.reason||row.kind==='plugin')throw Error('所选扩展已变化或不可用，请重新选择。')
    const {kind,name,file}=row
    extensions.push({kind,name,id,...(kind==='skill'&&row.source==='TechCode'?{personal:true}:{})})
    if(kind==='skill')skills.push({id,name,dir:row.builtin?'':path.dirname(file),body:row.body})
    else{
      if(mode==='read')throw Error('只读分析不能启动 MCP 插件。请切换到逐项确认。')
      const tag='tc'+id.slice(0,8)
      mcpServers[tag]=row.config
      services.push({id,tag,name,file,startup:row.startup})
    }
  }
  if(skills.reduce((n,s)=>n+s.body.length,0)>60000)throw Error('所选技能总长度过大，请减少数量。')
  return {skills,services,mcpServers,extensions}
}
