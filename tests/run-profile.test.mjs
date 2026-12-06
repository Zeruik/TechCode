import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {runSetup,shellArgs} from '../src/run-profile.mjs'
import {Shells} from '../src/workbench.mjs'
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
