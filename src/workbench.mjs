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
          if(!content){if(row.path.toLowerCase().includes(needle))list.push({name:row.path});continue}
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
const quote=x=>!win?"'"+x.replaceAll("'", "'\\''")+"'":"'"+x.replaceAll("'","''").replace(/[‘’‛‚]/g,c=>c+c)+"'"
export function presets(p,file){
  const run=[],build=[]
  const ext=path.extname(file||'').toLowerCase()
  if(file){
    const f=quote('.'+path.sep+path.relative(p,inside(p,file)))
    const bin=quote('.'+path.sep+file.slice(0,-ext.length)+(win?'.exe':'.out'))
    if(ext==='.py'){run.push('python '+f);build.push('python -m py_compile '+f)}
    if(['.js','.cjs','.mjs','.ts'].includes(ext)){run.push('node '+f);build.push(ext==='.ts'?'tsc --noEmit '+f:'node --check '+f)}
    if(['.c','.cc','.cpp','.cxx'].includes(ext)){
      const cc=(ext==='.c'?'gcc':'g++')+' '+f+' -o '+bin
      build.push(cc);run.push(!win?cc+' && '+bin:cc+'; if ($? -and $LASTEXITCODE -eq 0) { & '+bin+' }')
    }
    if(ext==='.java'){run.push('java '+f);build.push('javac '+f)}
    if(ext==='.ps1')run.push((win?'& ':'pwsh ')+f)
    if(ext==='.html')run.push('python -m http.server 8000 --bind 127.0.0.1')
  }
  const has=f=>{try{return fs.statSync(inside(p,f)).isFile()}catch{return false}}
  if(has('Cargo.toml')){run.push('cargo run');build.push('cargo build')}
  if(has('go.mod')){run.push('go run .');build.push('go build .')}
  if(has('CMakeLists.txt'))build.push(!win?'cmake -S . -B build && cmake --build build':'cmake -S . -B build; if ($?) { cmake --build build }')
  try{
    const pkg=JSON.parse(preview(p,'package.json'))
    for(const k of ['build','dev','start','test'])if(pkg.scripts?.[k])(k==='build'?build:run).push((win?'npm.cmd run ':'npm run ')+k)
  }catch{}
  return {run,build}
}
export class Shells{
  sessions=new Map()
  constructor(packaged,send){this.packaged=packaged;this.send=send}
  close(){for(const p of this.sessions.values())try{p.kill()}catch{}}
  handle(project,{op,id,data,cols=80,rows=25,command=''}) {
    const p=this.sessions.get(id)
    if(op==='stop'){p?.kill();this.sessions.delete(id);return true}
    if(op==='data'){if(p&&typeof data==='string'&&data.length<=80000)p.write(data);return true}
    cols=Math.max(2,Math.min(500,cols|0));rows=Math.max(2,Math.min(240,rows|0))
    if(op==='resize'){p?.resize(cols,rows);return true}
    if(op!=='new'||p||!id||typeof command!=='string'||command.length>1900||hasSecret(command))throw Error('请检查终端命令。')
    if(this.sessions.size>=8)throw Error('已有 8 个终端，请先终止不再使用的会话。')
    const cwd=inside(project,'.')
    const ps=!win?'/bin/bash':path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/KEY|TOKEN|PASSWORD|SECRET|NODE_OPTIONS|ELECTRON|CREDENTIAL/i.test(k)))
    const args=!win?(command?['-c',command+'\nexec /bin/bash -i']:['-i']):['-NoLogo','-NoProfile','-NoExit']
    if(command&&win)args.push('-EncodedCommand',Buffer.from(command,'utf16le').toString('base64'))
    const pty=createRequire(import.meta.url)(this.packaged?path.join(process.resourcesPath,'terminal/lib/index.js'):'node-pty')
    const proc=pty.spawn(ps,args,{name:'xterm-256color',cols,rows,env,cwd,useConpty:true,useConptyDll:false})
    this.sessions.set(id,proc)
    proc.onData(data=>this.send({type:'tty',data,id}))
    proc.onExit(({exitCode})=>{this.sessions.delete(id);this.send({type:'tty',exitCode,id})})
    return true
  }
}
