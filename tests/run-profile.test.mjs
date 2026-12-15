import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {runSetup,shellArgs} from '../src/run-profile.mjs'
import {Shells} from '../src/workbench.mjs'
import {assistedRuns,resolveRun,runChoices,chosenEntry} from '../src/run-assist.mjs'
const win=process.platform==='win32',ext=win?'.exe':''
function env(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'tc-runtime-')),p=path.join(base,'p'),u=path.join(base,'user'),bin=path.join(base,'bin')
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  for(const d of [p,u,bin])fs.mkdirSync(d)
  function put(file,text){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,typeof text==='string'?text:JSON.stringify(text))}
  const exe=(d,n)=>{const file=path.join(d,n+ext);put(file,'Not executed');fs.chmodSync(file,0o755);return file}
  return {base,p,u,bin,put,exe}
}
test('Run setup can use VS Code settings, user profiles and explicit interpreter selection without executing config',t=>{
  const {p,u,bin,put,exe}=env(t)
  const local=exe(path.join(p,'.venv',win?'Scripts':'bin'),'python'),system=exe(bin,'python')
  const profile=exe(path.join(u,'tools'),'python')
  const userShell=exe(bin,win?'pwsh':'bash')
  put(path.join(u,'profiles/test/settings.json'),{'python.defaultInterpreterPath':profile})
  put(path.join(u,'settings.json'),{'python.defaultInterpreterPath':system,
    ['terminal.integrated.profiles.'+(win?'windows':process.platform==='darwin'?'osx':'linux')]:{Trusted:{path:userShell}}})
  put(path.join(p,'.vscode/settings.json'),{'python.defaultInterpreterPath':'${workspaceFolder}/.venv'})
  const name="source folder/a'b.py";put(path.join(p,name),'')
  put(path.join(p,'.vscode/launch.json'),{configurations:[
    {name:'unit tests',type:'debugpy',request:'launch',module:'unittest',args:['-v']},
    {name:'run current',type:'debugpy',request:'launch',program:'${file}',args:['a b']},
    {name:'reject',type:'debugpy',request:'launch',program:'${file}',envFile:'.env'}]})
  put(path.join(u,'tasks.json'),{tasks:[{label:'user task',type:'process',command:'python',args:['-V'],group:'build'},
    {label:'ignore me',type:'shell',command:'python',args:['${command:debug}']}]})
  const info=runSetup(p,name,{user:u,search:bin})
  assert.equal(info.targets.run[0].executable,local)
  assert(info.targets.run[0].command.includes(win?"a''b":"a'\\''b"))
  assert(info.terminals.some(s=>s.file===userShell&&s.name==='Trusted'))
  assert(info.tools.python.some(s=>s.file===profile))
  assert(info.targets.run.some(s=>s.label==='unit tests'&&s.command.includes('unittest')))
  assert(info.targets.build.some(s=>s.label==='user task'))
  assert(!JSON.stringify(info.targets).includes('reject')&&!JSON.stringify(info.targets).includes('ignore me'))
  const change=runSetup(p,name,{user:u,search:bin,selected:{python:system}})
  assert.equal(change.targets.run[0].executable,system)
  fs.unlinkSync(system)
  assert.equal(runSetup(p,name,{user:u,search:bin,selected:{python:system}}).targets.run[0].executable,local)
})
test('Run with no open file finds project entry points, distinguishes a missing tool and never guesses external files',t=>{
  const {p,u,put,exe,bin}=env(t)
  const options={user:u,search:''}
  assert.deepEqual(runSetup(p,'',options).targets.run,[])
  put(path.join(p,'nest/app.py'),'')
  put(path.join(p,'entry.py'),'')
  put(path.join(p,'package.json'),{main:'../outside.mjs',scripts:{start:'not executed'}})
  put(path.join(p,'.vscode/launch.json'),{configurations:[
    {name:'nested source',type:'python',request:'launch',program:'${workspaceFolder}/nest/app.py'},
    {name:'ignore',type:'python',request:'launch',program:'../outside.mjs'}]})
  let r=runSetup(p,'',options)
  assert(r.targets.run.some(v=>v.label==='entry.py'&&!v.executable))
  assert(r.targets.run.some(v=>v.label==='nested source'))
  assert(!r.targets.run.some(v=>v.label==='ignore'))
  assert(r.targets.run.some(v=>v.source==='package.json'))
  assert(runSetup(p,'gone.py',options).missing)
  assert.equal(shellArgs('unknown'+ext),null)
  const node=exe(bin,'node');put(path.join(p,'server.js'),'')
  assert.equal(runSetup(p,'server.js',{...options,search:bin}).targets.run[0].executable,node)
})
test('Ending TechCode cleans its PTYs once and project boundaries apply to active shell input',()=>{
  const shells=new Shells(false,()=>{}),stops=[]
  for(const project of ['A','B'])shells.sessions.set(project,{project,kill:()=>stops.push(project)})
  assert.throws(()=>shells.handle('B',{id:'A',op:'data',data:'wrong project'}))
  assert.deepEqual(stops,[])
  shells.close();shells.close()
  assert.deepEqual(stops,['A','B']);assert.equal(shells.sessions.size,0)
})
test('C++ source uses a verified configured compiler and exposes VS Code cppbuild targets',t=>{
  const {p,u,bin,put,exe}=env(t),compiler=exe(path.join(p,'tools'),'clang++')
  exe(bin,'g++')
  put(path.join(p,'demo.cpp'),'int main(){}')
  put(path.join(p,'.vscode/c_cpp_properties.json'),{configurations:[{compilerPath:compiler}]})
  put(path.join(p,'.vscode/tasks.json'),{tasks:[{label:'C/C++ build active file',type:'cppbuild',command:compiler,
    args:['-g','${file}','-o','${fileDirname}/demo.out'],group:{kind:'build',isDefault:true}}]})
  const r=runSetup(p,'demo.cpp',{user:u,search:bin})
  assert.equal(r.targets.run[0].executable,compiler)
  assert(r.targets.build.some(t=>t.label==='C/C++ build active file'&&t.executable===compiler))
  assert(!fs.existsSync(path.join(p,'demo.out')))
})

test('Assisted runs use the saved file as one literal argument, reject stale approval and prefer the local venv',t=>{
  const {p,u,bin,put,exe}=env(t)
  const local=exe(path.join(p,'.venv',win?'Scripts':'bin'),'python'),global=exe(bin,'python')
  put(path.join(u,'settings.json'),{'python.defaultInterpreterPath':global})
  const name=path.join('项目 文件',"name$space';.py"),options={user:u,search:bin}
  put(path.join(p,name),'print(1)')
  const preview=()=>assistedRuns(p,name,options).entries[0]
  const row=preview()
  assert.equal(row.executable,local)
  assert.equal(row.origin,'.venv')
  const resolve=(input=row,opts=options)=>resolveRun(p,{name,version:input.version},input.command,opts)
  assert.deepEqual(resolve(),{file:local,args:['.'+path.sep+name]})
  assert.throws(()=>resolve({...row,command:row.command+' --eval foo'}))
  assert.throws(()=>resolve(row,{...options,dirty:()=>true}),/已变化/)
  assert.throws(()=>resolve(row,{...options,selected:{python:global}}))
  put(path.join(p,name),'print(2)')
  assert.throws(()=>resolve(),/已变化/)
  const second=preview()
  put(path.join(p,'requirements.txt'),'test==1.1')
  assert.throws(()=>resolve(second),/已变化/)
  const last=preview()
  assert.deepEqual(last.manifests,['requirements.txt'])
  fs.unlinkSync(local)
  assert.throws(()=>resolve(last),/已变化/)
})
test('Run recommendations see coarse types only. Raw suggestions, scripts and stale choices cannot execute',t=>{
  const {p,u,bin,put,exe}=env(t)
  const options={user:u,search:bin}
  exe(bin,'node')
  put(path.join(p,'package.json'),{scripts:{start:'node secret.js'},dependencies:{'sample-module':'^1.0.0'}})
  put(path.join(p,'.vscode/tasks.json'),{tasks:[{label:'disallow',command:'node',args:['-e','throw Error()']}]})
  for(const name of ['index.js','private-name.js','main.py','manual.ps1'])put(path.join(p,name),'private content')
  const info=assistedRuns(p,'',options),rows=info.entries
  assert.equal(rows.length,3)
  const publicData=runChoices(rows),index=rows.findIndex(r=>r.name==='index.js')
  assert(!/sample-module|secret|private|vscode|[\\/]/i.test(JSON.stringify(publicData)))
  assert.equal(publicData[index].kind,'index')
  assert.deepEqual(rows[index].absent,['sample-module'])
  const suggest=text=>chosenEntry([{type:'text',text}],rows)
  assert.equal(suggest(String(index+1)),index)
  for(const raw of ['0','100','node app','1 --eval','1\n2',String(rows.findIndex(r=>!r.executable)+1)])assert.equal(suggest(raw),-1)
  assert.equal(chosenEntry([{type:'tool_use'}],rows),-1)
  assert.equal(assistedRuns(p,'manual.ps1',options).entries.length,0)
  assert.equal(assistedRuns(p,'missing.py',options).entries.length,0)
  assert.equal(assistedRuns(p,'main.py',options).entries[0].executable,null)
  put(path.join(p,'node_modules','sample-module','package.json'),'{}')
  assert.throws(()=>resolveRun(p,{name:'',version:rows[index].version},rows[index].command,options))
})
test('A requested stop must wait for the assistant process exit, and sends one kill at most',()=>{
  let stopped=0
  const shells=new Shells(false,()=>{}),proc={project:'here',assisted:true,kill:()=>stopped++}
  shells.sessions.set('process',proc)
  for(let i=0;i<4;i++)shells.handle('here',{id:'process',op:'stop'})
  assert.equal(stopped,1)
  assert.equal(shells.sessions.get('process'),proc)
  assert.equal(proc.stopping,true)
})
