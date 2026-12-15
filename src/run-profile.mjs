import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {parse} from 'jsonc-parser'
import {inside} from './paths.mjs'
import {sensitive} from './extensions.mjs'
const win=process.platform==='win32'
const platform=win?'windows':process.platform==='darwin'?'osx':'linux'
const safe=s=>typeof s==='string'&&s.length<=1900&&!/[\0-\x1f\u202a-\u202e\u2066-\u2069]/.test(s)&&!sensitive(s)
const local=s=>safe(s)&&!/^[/\\]{2}|^[a-z]+:\/\//i.test(s)
export const quote=s=>win?"'"+s.replaceAll("'","''").replace(/[‘’‛‚]/g,c=>c+c)+"'":"'"+s.replaceAll("'","'\\''")+"'"
const invoke=s=>(win?'& ':'')+quote(s)
export const runtimes=['python','node','npm','tsx','tsc','gcc','g++','clang','clang++','cl','cmake','cargo','rustc','go','java','javac','dotnet','msbuild','pwsh','bash','php','ruby']

// An external source often lives under src/ or tests/. Offer its nearest project;
// the main process displays the chosen folder and requires explicit confirmation.
export function sourceWorkspace(file,recent=[]){
  const folder=path.dirname(file),stop=new Set([os.homedir(),os.tmpdir(),path.parse(folder).root].map(p=>path.resolve(p)))
  let dir=folder
  for(let i=0;i<6&&!stop.has(dir);i++,dir=path.dirname(dir)){
    if(recent.includes(dir))return dir
    for(const marker of ['.vscode','.git','CMakeLists.txt','package.json','pyproject.toml','Cargo.toml','go.mod','pom.xml','build.gradle','global.json']){
      try{
        const st=fs.lstatSync(path.join(dir,marker))
        if(!st.isSymbolicLink()&&(st.isFile()||st.isDirectory()))return dir
      }catch{}
    }
  }
  return folder
}

// Reading a config or picking a target never spawns a program. Commands are
// constructed from literal tokens, shown first, and run only on the final click.
export function executable(file){
  if(!local(file)||!path.isAbsolute(file)||win&&!/\.(?:exe|cmd|bat)$/i.test(file))return false
  if(win&&/[\\/]Microsoft[\\/]WindowsApps[\\/](?:python(?:3(?:\.\d+)?)?|py)\.exe$/i.test(file))return false
  try{
    const stat=fs.statSync(file)
    return stat.isFile()&&stat.size>0&&(win||!!(stat.mode&0o111))
  }catch{return false}
}
function config(root,name){
  if(!root)return {}
  try{
    const file=inside(root,name),stat=fs.statSync(file)
    if(!stat.isFile()||stat.size>600000)return {}
    const errors=[],data=parse(fs.readFileSync(file,'utf8'),errors,{allowTrailingComma:true})
    return errors.length?{}:data||{}
  }catch{return {}}
}
const list=x=>Array.isArray(x)?x.slice(0,64):[]
function userConfig(){
  const portable=process.env.VSCODE_PORTABLE
  if(portable&&local(portable)&&path.isAbsolute(portable))return path.join(portable,'user-data','User')
  const home=os.homedir()
  const root=win?process.env.APPDATA:platform==='osx'?path.join(home,'Library','Application Support'):(process.env.XDG_CONFIG_HOME||path.join(home,'.config'))
  return local(root)&&path.isAbsolute(root)?path.join(root,'Code','User'):null
}
function toolKey(name){
  const id=path.basename(name||'').replace(/\.(?:exe|cmd|bat)$/i,'').toLowerCase()
  return /^python(?:3(?:\.\d+)?)?$/.test(id)?'python':runtimes.includes(id)?id:''
}
export function runSetup(project,file='',{user=userConfig(),search=process.env.PATH,selected={}}={}){
  inside(project,'.')
  const targets={run:[],build:[]},tools={},preferred=Object.create(null)
  const userSettings=config(user,'settings.json'),settings=config(project,'.vscode/settings.json')
  const tasks=config(project,'.vscode/tasks.json'),cpp=config(project,'.vscode/c_cpp_properties.json')
  let profiles=[]
  try{
    const root=inside(user,'profiles')
    profiles=fs.readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()&&/^[a-z0-9_-]{1,64}$/i.test(d.name)).slice(0,12)
      .map(d=>{
        const dir=inside(root,d.name)
        return {label:'Profile '+d.name,settings:config(dir,'settings.json'),tasks:config(dir,'tasks.json')}
      })
  }catch{}
  const vars={workspaceFolder:project,userHome:os.homedir(),workspaceFolderBasename:path.basename(project)}
  function projectFile(name){
    try{
      if(!local(name)||!name)return
      const full=inside(project,name)
      if(fs.statSync(full).isFile())return full
    }catch{}
  }
  const active=projectFile(file)
  if(active)Object.assign(vars,{file:active,fileDirname:path.dirname(active),relativeFile:path.relative(project,active),
    fileBasename:path.basename(active),fileBasenameNoExtension:path.basename(active,path.extname(active))})
  const expand=s=>{
    if(!safe(s))return
    const v=s.replace(/\$\{([^}]+)\}/g,(match,key)=>Object.hasOwn(vars,key)?vars[key]:match)
    if(!v.includes('$'+'{')&&safe(v))return v
  }
  const dirs=[...new Set((search||'').split(path.delimiter).filter(d=>local(d)&&path.isAbsolute(d)))].slice(0,120)
  const endings=win?['.exe','.cmd','.bat']:['']
  const addTool=(id,value,source)=>{
    const dir=expand(value)
    if(!id||!dir||!local(dir))return
    const abs=path.resolve(project,dir.startsWith('~/')?path.join(os.homedir(),dir.slice(2)):dir)
    const file=[abs,...(id==='python'?[path.join(abs,win?'Scripts/python.exe':'bin/python'),path.join(abs,'python.exe')]:[])]
      .find(f=>executable(f)&&(source==='TechCode'||toolKey(f)===id||id==='python'&&win&&path.basename(f).toLowerCase()==='py.exe'))
    if(!file)return
    tools[id]??=[]
    if(!tools[id].some(t=>t.file===file))tools[id].push({file,source})
    return file
  }
  function lookup(id){
    if(!id)return
    if(!Object.hasOwn(preferred,id)){
      tools[id]??=[]
      addTool(id,selected[id],'TechCode')
      if(id==='python'){
        for(const k of ['python.defaultInterpreterPath','python.pythonPath'])addTool(id,settings[k],'.vscode/settings.json')
        for(const d of ['.venv','venv'])addTool(id,d,d)
        for(const k of ['python.defaultInterpreterPath','python.pythonPath'])addTool(id,userSettings[k],'User/settings.json')
      }
      if(['tsx','tsc'].includes(id))addTool(id,path.join('node_modules','.bin',id+(win?'.cmd':'')),'node_modules')
      if(['gcc','g++','clang','clang++','cl'].includes(id)){
        for(const t of list(tasks.tasks))if(t?.type==='cppbuild')addTool(id,t[platform]?.command||t.command,'.vscode/tasks.json')
        for(const row of list(cpp.configurations))addTool(id,row?.compilerPath,'.vscode/c_cpp_properties.json')
        for(const [d,source] of [[settings,'.vscode/settings.json'],[userSettings,'User/settings.json']])addTool(id,d['C_Cpp.default.compilerPath'],source)
      }
      if(win&&id==='msbuild'){
        for(const root of new Set([process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(p=>local(p)&&path.isAbsolute(p)))){
          for(const year of ['18','2026','2022','2019'])for(const edition of ['Community','Professional','Enterprise','BuildTools']){
            const file=path.join(root,'Microsoft Visual Studio',year,edition,'MSBuild','Current','Bin','MSBuild.exe')
            if(addTool(id,file,'Visual Studio'))break
          }
        }
      }
      const names=id==='python'?(win?['python','python3','py']:['python3','python']):[id]
      find:for(const name of names)for(const dir of dirs)for(const ext of endings)
        if(addTool(id,path.join(dir,name+ext),'PATH'))break find
      if(id==='python')for(const p of profiles)for(const key of ['python.defaultInterpreterPath','python.pythonPath'])addTool(id,p.settings[key],p.label)
      preferred[id]=tools[id][0]?.file
    }
    return preferred[id]
  }
  function add(mode,label,id,tail='',source='',cwd='',override=''){
    const exe=lookup(id),target=override||exe
    const cmd=(id?(target?invoke(target):id)+' ':'')+tail
    const command=cwd&&cwd!==project?(win?'Set-Location -LiteralPath '+quote(cwd)+'; if ($?) { '+cmd+' }':'cd -- '+quote(cwd)+' && '+cmd):cmd
    if(safe(command)&&safe(label)&&!targets[mode].some(o=>o.command===command&&o.source===source))
      targets[mode].push({label,command,tool:id,executable:target,source})
  }
  function fromFile(full){
    const name=path.relative(project,full),ext=path.extname(name).toLowerCase()
    const f=quote('.'+path.sep+name)
    const run=(id,tail=f)=>add('run',name,id,tail),build=(id,tail=f)=>add('build',name,id,tail)
    if(ext==='.py'){run('python');build('python','-m py_compile '+f)}
    if(ext==='.sln'||ext==='.slnx'||ext==='.vcxproj')build('msbuild',f+' /t:Build')
    if(['.js','.cjs','.mjs'].includes(ext)){run('node');build('node','--check '+f)}
    if(['.ts','.mts','.cts','.tsx','.jsx'].includes(ext)){
      run('tsx');build('tsc','--noEmit '+f)
    }
    if(['.c','.cc','.cpp','.cxx','.rs'].includes(ext)){
      const bin='.'+path.sep+name.slice(0,-ext.length)+(win?'.exe':'.out')
      inside(project,bin,true)
      const candidates=ext==='.rs'?['rustc']:ext==='.c'?['gcc','clang']:['g++','clang++']
      if(win&&ext!=='.rs')candidates.push('cl')
      const found=candidates.filter(id=>lookup(id)),cc=found.find(id=>tools[id][0].source!=='PATH')||found[0]||candidates[0],tail=cc==='cl'?'/nologo /EHsc '+f+' '+quote('/Fe:'+bin):f+' -o '+quote(bin)
      build(cc,tail);run(cc,tail+(win?'; if ($? -and $LASTEXITCODE -eq 0) { '+invoke(bin)+' }':' && '+invoke(bin)))
    }
    if(ext==='.go')run('go','run '+f)
    if(ext==='.java'){run('java');build('javac')}
    if(ext==='.ps1')run(win?'':'pwsh',win?'& '+f:'-File '+f)
    if(ext==='.sh')run('bash')
    if(ext==='.rb')run('ruby')
    if(ext==='.php')run('php')
    if(/\.html?$/.test(ext))run('',(win?'Start-Process -FilePath ':platform==='osx'?'open ':'xdg-open ')+f)
  }
  if(active)fromFile(active)
  for(const [entries,origin,launch] of [
    [config(project,'.vscode/launch.json').configurations,'.vscode/launch.json',true],
    [userSettings.launch?.configurations,'User/settings.json',true],
    [tasks.tasks,'.vscode/tasks.json'],
    [config(user,'tasks.json').tasks,'User/tasks.json'],
    ...profiles.flatMap(p=>[[p.settings.launch?.configurations,p.label,true],[p.tasks.tasks,p.label]])
  ]){
    for(const row of list(entries)){
      if(!row||typeof row!=='object')continue
      const v={...row,...row[platform]}
      if(v.env||v.envFile||v.options?.env||v.options?.shell||v.dependsOn||v.preLaunchTask||v.postDebugTask||
        v.args!=null&&(!Array.isArray(v.args)||v.args.length>64))continue
      const args=(v.args||[]).map(x=>expand(x)),label=v.name||v.label
      if(!safe(label)||!label||args.some(x=>x==null)||sensitive(args.join(' '))||
        /password|token|secret|credential|api[_-]?key/i.test(args.join(' ')))continue
      let id,custom,cwd
      try{
        cwd=inside(project,expand(v.cwd||v.options?.cwd||'.'))
        if(!fs.statSync(cwd).isDirectory())continue
      }catch{continue}
      if(launch){
        if(v.request!=='launch'||v.runtimeArgs?.length||v.pythonArgs?.length)continue
        id=['python','debugpy'].includes(v.type)?'python':['node','pwa-node'].includes(v.type)?'node':''
        if(!id){
          const exe=projectFile(expand(v.program))
          if(!['cppvsdbg','cppdbg','coreclr'].includes(v.type)||!exe||!executable(exe)||win&&!/\.exe$/i.test(exe))continue
          add('run',label,'',[invoke(exe),...args.map(quote)].join(' '),origin,cwd)
          continue
        }
        custom=v.runtimeExecutable||v.python
        const file=projectFile(expand(v.program))
        if(file)args.unshift(file)
        else if(id==='python'&&typeof v.module==='string'&&/^[a-z_][a-z\d_.]{0,100}$/i.test(v.module))args.unshift('-m',v.module)
        else continue
      }else if(v.type==='npm'&&safe(v.script)&&/^[a-z\d_:-]{1,64}$/i.test(v.script)){
        id='npm';args.unshift('run',v.script)
      }else{
        if(!['process','shell','cppbuild'].includes(v.type))continue
        custom=expand(v.command)
        if(!custom||!local(custom)||(id=toolKey(custom))==='')continue
        if(v.type==='cppbuild'&&!['gcc','g++','clang','clang++','cl'].includes(id))continue
      }
      lookup(id)
      const specified=custom&&expand(custom),pathHint=specified&&/[\\/]/.test(specified)
      if(custom&&(!specified||toolKey(specified)!==id))continue
      const explicit=pathHint&&addTool(id,specified,origin)
      if(pathHint&&!explicit)continue
      const mode=v.group==='build'||v.group?.kind==='build'?'build':'run'
      add(mode,label,id,args.map(quote).join(' '),origin,cwd,selected[id]&&preferred[id]||explicit)
    }
  }
  const pkg=config(project,'package.json')
  for(const k of ['build','dev','start','test'])if(pkg.scripts?.[k])add(k==='build'?'build':'run','npm run '+k,'npm','run '+k,'package.json')
  for(const [mark,id,arg] of [['Cargo.toml','cargo',''],['go.mod','go',' .']]){
    if(projectFile(mark))for(const mode of ['run','build'])add(mode,mark,id,mode+arg)
  }
  if(projectFile('CMakeLists.txt')){
    const cc=lookup('cmake'),build=(cc?invoke(cc):'cmake')+' --build build'
    add('build','CMakeLists.txt','cmake','-S . -B build'+(win?'; if ($? -and $LASTEXITCODE -eq 0) { '+build+' }':' && '+build))
  }
  let top=[]
  try{top=fs.readdirSync(project).slice(0,160)}catch{}
  for(const name of top.filter(n=>/\.(?:slnx?|vcxproj)$/i.test(n)).slice(0,10)){
    const f=projectFile(name);if(f)add('build',name,'msbuild',quote(f)+' /t:Build')
  }
  for(const name of top.filter(n=>/\.(?:csproj|fsproj|vbproj)$/i.test(n)).slice(0,10)){
    const f=projectFile(name)
    if(!f)continue
    add('run',name,'dotnet','run --project '+quote(f))
    add('build',name,'dotnet','build '+quote(f))
  }
  if(!active){
    const candidates=[pkg.main,'main.py','app.py','manage.py','index.js','main.js','src/main.ts','src/main.py','main.cpp','main.c','index.html']
    candidates.push(...top.filter(s=>/\.(py|js|mjs|ts|html?|cpp|rs|c|java)$/i.test(s)))
    for(const name of [...new Set(candidates)].slice(0,28)){
      const f=projectFile(name)
      if(!f)continue
      try{fromFile(f)}catch{}
    }
  }
  lookup('python');lookup('node')
  const terminals=[]
  function shell(file,name,source){
    if(!safe(name)||!file||!shellArgs(file)||!executable(file)||terminals.some(t=>t.file===file))return
    terminals.push({file,name,source})
  }
  for(const [cfg,source] of [[settings,'.vscode/settings.json'],[userSettings,'User/settings.json'],...profiles.map(p=>[p.settings,p.label])]){
    const k='terminal.integrated.',entries=Object.entries(cfg[k+'profiles.'+platform]||{})
    const wanted=cfg[k+'defaultProfile.'+platform]
    for(const [name,p] of entries.slice(0,32).sort((a,b)=>Number(b[0]===wanted)-Number(a[0]===wanted))){
      if(!p||p.env||p.args?.length)continue
      for(const f of Array.isArray(p.path)?p.path.slice(0,6):[p.path]){const file=expand(f);if(file&&path.isAbsolute(file))shell(file,name,source)}
    }
  }
  for(const id of win?['pwsh','powershell','cmd','bash']:['bash','zsh','sh','fish','pwsh']){
    for(const d of dirs){const f=path.join(d,id+(win?'.exe':''));if(executable(f)){shell(f,id,'PATH');break}}
  }
  return {targets,tools,terminals,shell:selected.shell||'',missing:!!file&&!active}
}
export function shellArgs(file){
  switch(path.basename(file).toLowerCase().replace(/\.exe$/,'')){
    case 'pwsh':case 'powershell':return ['-NoLogo','-NoProfile']
    case 'cmd':return win?['/d']:null
    case 'bash':return ['--noprofile','--norc','-i']
    case 'zsh':return ['-f','-i']
    case 'sh':return ['-i']
    case 'fish':return ['--no-config','-i']
    default:return null
  }
}
