import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {inside} from './paths.mjs'
import {runSetup} from './run-profile.mjs'

const win=process.platform==='win32'
const inputs={
  node:['package.json','package-lock.json','yarn.lock','pnpm-lock.yaml','bun.lock','bun.lockb'],
  python:['pyproject.toml','requirements.txt','poetry.lock','uv.lock','Pipfile','Pipfile.lock']
}
const unsafe='请重新选择运行环境。'
const changed='文件或运行环境已变化，请重新检查后确认。'
const digest=data=>createHash('sha256').update(data).digest('hex')
function fingerprint(file){
  const {dev,ino,mtimeNs,ctimeNs,size}=fs.statSync(file,{bigint:true})
  return [dev,ino,mtimeNs,ctimeNs,size].map(String)
}

// The general F5 profile also contains shell commands. Never feed those to this
// runner. Only a saved Python/Node file and a discovered interpreter are eligible.
function manifest(root,tool){
  const marks=[],absent=[]
  for(const name of inputs[tool]){
    const target=path.join(root,name)
    if(!fs.lstatSync(target,{throwIfNoEntry:false}))continue
    const file=inside(root,name),stat=fs.statSync(file)
    if(!stat.isFile())throw Error(unsafe)
    const small=stat.size<=512*1024?fs.readFileSync(file):null
    marks.push([name,fingerprint(file),small?digest(small):null])
    if(name!=='package.json'||!small)continue
    let pkg
    try{pkg=JSON.parse(small.toString('utf8'))}catch{continue}
    const deps=pkg?.dependencies
    if(deps&&typeof deps==='object'&&!Array.isArray(deps)){
      for(const id of Object.keys(deps).slice(0,80)){
        if(!/^(?:@[a-z0-9_-]+\/)?[a-z0-9_-][\w.-]{0,90}$/i.test(id))continue
        try{inside(root,path.join('node_modules',id,'package.json'))}catch{absent.push(id)}
      }
    }
  }
  return {marks,absent}
}
export function assistedRuns(root,name='',options={}){
  const setup=runSetup(root,name,options),entries=[],metadata=new Map()
  if(setup.missing)return {entries,missing:true,other:false}
  for(const row of setup.targets.run){
    const {tool,label,source,executable}=row
    if(source||!['python','node'].includes(tool)||entries.length===12)continue
    const full=inside(root,label)
    if(name&&full!==inside(root,name))continue
    const stat=fs.statSync(full)
    if(!stat.isFile())continue
    if(!metadata.has(tool))metadata.set(tool,manifest(root,tool))
    const {marks,absent}=metadata.get(tool)
    const origin=setup.tools[tool].find(it=>it.file===executable)?.source
    // A shell shim and a Microsoft Store alias do not identify a runnable interpreter.
    const direct=!!executable&&(!win||/\.exe$/i.test(executable)&&!/[\\/]WindowsApps[\\/]/i.test(executable))
    const stamp=direct?[fs.realpathSync.native(executable),fingerprint(executable)]:null
    const version=digest(JSON.stringify([root,name,row,stamp,marks,absent,fingerprint(full),
      stat.size<=4*1024*1024?digest(fs.readFileSync(full)):null]))
    entries.push({name:label,command:row.command,tool,executable:direct?executable:null,origin,
      manifests:marks.map(([key])=>key),absent:absent.slice(0,8),version})
  }
  return {entries,missing:setup.missing,other:setup.targets.run.length>entries.length}
}
export function resolveRun(root,target,command,options={}){
  if(typeof target.name!=='string'||typeof target.version!=='string')throw Error(unsafe)
  const {entries}=assistedRuns(root,target.name,options)
  const row=entries.find(r=>r.version===target.version&&r.command===command)
  if(!row?.executable||options.dirty?.(inside(root,row.name)))throw Error(changed)
  // Always use a single literal argv entry. No interpolation, PowerShell or -NoExit.
  return {file:row.executable,args:['.'+path.sep+row.name]}
}

// The optional chooser receives no paths, source text, dependency names or commands.
export function runChoices(entries){
  return entries.map(({tool,name,executable,absent},i)=>{
    const stem=path.parse(name).name.toLowerCase()
    return {index:i+1,runtime:tool,available:!!executable,unresolved:absent.length,
      kind:['index','main','app','server','manage','cli','start'].includes(stem)?stem:/\b(test|spec)\b/.test(stem)?'test':'other'}
  })
}
export function chosenEntry(parts,entries){
  const raw=parts?.length===1&&parts[0]?.type==='text'&&parts[0].text
  const m=typeof raw==='string'&&/^\s*(\d{1,2})\s*$/.exec(raw)
  const at=m?Number(m[1])-1:-1
  return entries[at]?.executable?at:-1
}
