import {logic} from './logic-runtime.mjs'
import {runSetup,executable,shellArgs} from './run-profile.mjs'
import {resolveRun} from './run-assist.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {createRequire} from 'node:module'
import {inside,preview,listing} from './paths.mjs'
import {hasSecret} from './providers.mjs'
import {put,read} from './store.mjs'

export class Timeline{
  constructor(dir,emit){this.base=dir;this.emit=emit}
  dir(p){return inside(this.base,'timeline/'+createHash('sha256').update(p.toLowerCase()).digest('hex'),true)}
  rows(p){return read(inside(this.base,path.join(this.dir(p),'index.json'),true),[])}
  get(p,id){
    const r=this.rows(p).find(x=>x.id===id)
    if(!r)throw Error('没有此版本。')
    return {...r,...JSON.parse(gunzipSync(fs.readFileSync(inside(this.dir(p),id+'.gz')),{maxOutputLength:24000000}))}
  }
  add(p,name,before,after,source){
    if(after===before||hasSecret(name+before+after))return
    try{
      const time=Date.now(),id=randomUUID(),dir=this.dir(p),rows=this.rows(p)
      fs.mkdirSync(dir,{recursive:true})
      const bytes=gzipSync(JSON.stringify({before,after}),{level:1})
      fs.writeFileSync(inside(dir,id+'.gz',true),bytes,{flag:'wx'})
      rows.unshift({id,time,name,source,size:bytes.length})
      let total=0
      const keep=rows.filter((r,i)=>i<500&&(total+=r.size)<=96000000)
      put(inside(dir,'index.json',true),keep)
      for(const r of rows.slice(keep.length))fs.unlinkSync(inside(dir,r.id+'.gz'))
      this.emit({type:'file-saved',name,project:p})
    }catch{this.emit({type:'timeline-error'})}
  }
}
export async function findIn(p,{q='',content=false}){
  const needle=q.slice(0,250).toLowerCase(),list=[],stack=['.']
  if(!needle&&content)return []
  let seen=0,total=0
  while(stack.length&&seen<4800&&list.length<120&&total<24000000){
    const folder=stack.pop()
    try{
      for(const row of listing(p,folder).items){
        if(++seen%32===0)await new Promise(r=>setImmediate(r))
        if(row.dir){if(!/^(?:node_modules|dist|target|\.venv|build|out)$/i.test(row.name))stack.push(row.path);continue}
        if(hasSecret(row.name))continue
        try{
          inside(p,row.path)
          if(!content){if(logic('files',row.path,q.slice(0,250)))list.push({name:row.path});continue}
          const v=preview(p,row.path)
          total+=v.length
          if(hasSecret(v))continue
          const lines=v.split('\n')
          for(let i=0;i<lines.length&&list.length<120;i++)if(lines[i].toLowerCase().includes(needle))list.push({name:row.path,line:i+1,text:lines[i].trim().slice(0,160)})
          if(total>=24000000)break
        }catch{}
      }
    }catch{}
  }
  return list.slice(0,120)
}
const win=process.platform==='win32'
export function presets(project,file){
  const {targets}=runSetup(project,file)
  return Object.fromEntries(Object.entries(targets).map(([mode,list])=>[mode,list.map(t=>t.command)]))
}
export class Shells{
  sessions=new Map()
  constructor(packaged,send,dirty=()=>false){this.packaged=packaged;this.send=send;this.dirty=dirty}
  close(){
    const active=[...this.sessions.values()]
    this.sessions.clear()
    for(const proc of active)try{proc.kill()}catch{}
  }
  handle(project,{op,id,data,cols=80,rows=25,command='',target},selected) {
    const p=this.sessions.get(id)
    if(p&&p.project!==project)throw Error('项目已改变，请重新打开。')
    if(op==='stop'){
      if(p?.assisted){
        if(!p.stopping){p.stopping=true;try{p.kill()}catch(e){p.stopping=false;throw e}}
      }else{p?.kill();this.sessions.delete(id)}
      return true
    }
    if(op==='data'){if(p&&typeof data==='string'&&data.length<=80000)p.write(data);return true}
    cols=Math.max(2,Math.min(500,cols|0));rows=Math.max(2,Math.min(240,rows|0))
    if(op==='resize'){p?.resize(cols,rows);return true}
    if(op!=='new'||p||!id||typeof command!=='string'||command.length>1900||hasSecret(command))throw Error('请检查终端命令。')
    if(this.sessions.size>=8)throw Error('已有 8 个终端，请先终止不再使用的会话。')
    const launch=target?.mode==='assist'?resolveRun(project,target,command,{selected,dirty:this.dirty}):null
    if(target&&!launch){
      const {targets,missing}=runSetup(project,target.name,{selected})
      if(missing||!['run','build'].includes(target.mode)||!targets[target.mode].some(o=>o.command===command&&(!o.tool||o.executable)))
        throw Error('请重新选择运行环境。')
    }
    const cwd=inside(project,'.')
    const override=!command&&selected?.shell
    if(override&&(!executable(override)||!shellArgs(override)))throw Error('请重新选择运行环境。')
    const ps=override||(!win?'/bin/bash':path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'))
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/KEY|TOKEN|PASSWORD|SECRET|NODE_OPTIONS|ELECTRON|CREDENTIAL/i.test(k)))
    const args=override?shellArgs(override):!win?(command?['-c',command+'\nexec /bin/bash -i']:['-i']):['-NoLogo','-NoProfile','-NoExit']
    if(command&&win)args.push('-EncodedCommand',Buffer.from(command,'utf16le').toString('base64'))
    const pty=createRequire(import.meta.url)(this.packaged?path.join(process.resourcesPath,'terminal/lib/index.js'):'node-pty')
    const proc=pty.spawn(launch?.file||ps,launch?.args||args,{name:'xterm-256color',cols,rows,env,cwd,useConpty:true,useConptyDll:false})
    if(launch)proc.assisted=true
    proc.project=project
    this.sessions.set(id,proc)
    proc.onData(data=>this.send({type:'tty',data,id}))
    proc.onExit(({exitCode})=>{
      if(this.sessions.get(id)!==proc)return
      this.sessions.delete(id)
      this.send({type:'tty',exitCode,id,...(proc.stopping?{stopped:true}:{})})
    })
    return true
  }
}
