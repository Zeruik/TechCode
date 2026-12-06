import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash,randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {parse} from 'jsonc-parser'
import {inside,preview} from './paths.mjs'
import {hasSecret} from './providers.mjs'

const digest=s=>createHash('sha256').update(s).digest('hex')
const maxSize=1800000
// A turn can identify the active tab, but never copy arbitrary editor fields or buffer contents.
// Revalidate a queued tab against the current root when it is consumed.
export function editorContext(project,tab){
  if(tab==null)return
  if(tab.project!==project)throw Error('项目已改变，请重新打开。')
  if(tab.name==null)return {project}
  if(typeof tab.name!=='string'||!tab.name||tab.name.length>2048||path.isAbsolute(tab.name)||hasSecret(tab.name))
    throw Error('请核对当前项目和文件名。')
  const full=inside(project,tab.name,tab.dirty===true)
  if(fs.existsSync(full)&&!fs.statSync(full).isFile())throw Error('请选择项目内的普通文件或文件夹。')
  return {project,name:path.relative(project,full),dirty:tab.dirty===true}
}
export function editorFile(project,op,a,timeline){
  if(project!==a.project||!a.name?.trim())throw Error('请核对当前项目和文件名。')
  const file=inside(project,a.name,true),name=path.relative(project,file)
  const prior=fs.existsSync(file)?preview(project,file,maxSize):null
  if(hasSecret(prior||''))throw Error('文件疑似包含凭据，无法在这里打开。')
  const hash=prior===null?null:digest(prior)
  if(op==='editOpen'){
    if(a.create&&prior!==null)throw Error('同名文件已经存在。')
    if(!a.create&&prior===null)throw Error('文件已移动。')
    return {name,hash,content:prior||''}
  }
  if(op!=='editSave'||typeof a.content!=='string'||Buffer.byteLength(a.content)>maxSize||hasSecret(a.content)||a.content.includes('\0'))throw Error('请检查文件大小或内容是否含有密钥。')
  if(a.hash!==hash)throw Error('磁盘文件已被修改。草稿已保留，请复制后重新载入。')
  const parent=path.dirname(file)
  fs.mkdirSync(parent,{recursive:true})
  const tmp=path.join(parent,'.techcode-'+randomUUID()+'.tmp')
  fs.writeFileSync(tmp,a.content,{flag:'wx'})
  try{
    inside(project,file,true)
    if(hash===null)fs.copyFileSync(tmp,file,fs.constants.COPYFILE_EXCL)
    else{
      if(digest(preview(project,file,maxSize))!==hash)throw Error('文件已改变。请复制草稿后重新载入。')
      fs.renameSync(tmp,file)
    }
  }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
  timeline?.add(project,name,prior,a.content,'编辑器')
  return {hash:digest(a.content)}
}
function json(file){
  try{if(fs.statSync(file).size<=8000000)return parse(fs.readFileSync(file,'utf8'),[],{allowTrailingComma:true})||{}}catch{}
  return {}
}
export const extensionId=id=>typeof id==='string'&&/^[\w-]{1,96}\.[\w-]{1,96}$/.test(id)
export function codeInfo(project){
  const env=process.env
  const mac=process.platform==='darwin',win=process.platform==='win32'
  const binary=win?'Code.exe':mac?'Resources/app/bin/code':'bin/code'
  const list=!win?(mac?['/Applications/Visual Studio Code.app/Contents',path.join(os.homedir(),'Applications/Visual Studio Code.app/Contents')]:['/usr/share/code','/opt/visual-studio-code','/snap/code/current/usr/share/code']):[path.join(env.LOCALAPPDATA||'','Programs','Microsoft VS Code'),path.join(env.ProgramFiles||'','Microsoft VS Code'),
    ...(env.PATH||'').split(';').filter(p=>/\\bin$/i.test(p)&&path.isAbsolute(p)&&fs.existsSync(path.join(p,'code.cmd'))).map(path.dirname)]
  let manifest
  const found=list.find(root=>{
    if(!fs.existsSync(path.join(root,binary)))return false
    const versions=fs.readdirSync(root).filter(p=>/^[a-f0-9]{8,40}$/i.test(p))
    manifest=['',...versions].map(v=>path.join(root,v,mac?'Resources':'resources','app')).find(p=>json(path.join(p,'product.json')).applicationName==='code')
    return !!manifest
  })
  const portable=found&&fs.existsSync(path.join(found,'data','user-data'))&&path.join(found,'data')
  const settings=json(path.join(portable?path.join(portable,'user-data'):path.join(win?env.APPDATA||'':path.join(os.homedir(),mac?'Library/Application Support':'.config'),'Code'),'User','settings.json'))
  let local={}
  try{local=json(inside(project,'.vscode/settings.json'))}catch{}
  const get=(k,fallback)=>local[k]??settings[k]??fallback
  const bound=(n,k,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi?n:k
  const extensions=new Map()
  const root=path.join(portable||path.join(os.homedir(),'.vscode'),'extensions')
  const rows=json(path.join(root,'extensions.json'))
  const folders=Array.isArray(rows)?rows.map(r=>r.relativeLocation):fs.existsSync(root)?fs.readdirSync(root):[]
  for(const name of folders.slice(0,2000)){
    if(!name||name.includes('..')||!/^[\w.-]+$/.test(name))continue
    const pkg=json(path.join(root,name,'package.json'))
    if(!pkg.name||!pkg.publisher)continue
    const id=pkg.publisher+'.'+pkg.name
    const title=pkg.displayName?.startsWith?.('%')?pkg.name:pkg.displayName
    if(extensionId(id))extensions.set(id,{id,name:String(title||pkg.name).slice(0,96),version:String(pkg.version||'').slice(0,22)})
  }
  return {exe:found?path.join(found,binary):null,version:found?json(path.join(manifest,'package.json')).version:null,
    tabSize:bound(get('editor.tabSize',4),4,1,8),spaces:get('editor.insertSpaces',true)!==false,
    fontSize:bound(get('editor.fontSize',14),14,10,30),wrap:get('editor.wordWrap','off')==='on',
    extensions:[...extensions.values()].sort((a,b)=>a.name.localeCompare(b.name))}
}
export async function openCode(project,showId){
  if(showId&&!extensionId(showId))throw Error('请输入完整插件 ID。')
  const {exe}=codeInfo(project)
  if(!exe)throw Error('未检测到本机 VS Code，请先安装并添加到 PATH。')
  const args=showId?['--open-url','vscode:extension/'+showId]:[inside(project,'.')]
  await new Promise((resolve,reject)=>{
    const child=spawn(exe,args,{detached:true,shell:false,stdio:'ignore'})
    child.once('error',reject);child.once('spawn',()=>{child.unref();resolve()})
  })
  return true
}
