// Offline QA only. Read two staged builds and optionally a separate copy of
// the installed binaries. Never run an installer or enumerate an app profile.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

// Independent scope for this release pair. A packaging change requires review,
// including when files.iss and rollback.iss both dropped the same file.
export const programFiles=Object.freeze([
  'TechCode.exe','techcode.ico','NOTICE.txt','LICENSE','LICENSES.chromium.html',
  'version','chrome_100_percent.pak','chrome_200_percent.pak','resources.pak','icudtl.dat',
  'snapshot_blob.bin','v8_context_snapshot.bin','vk_swiftshader_icd.json',
  'd3dcompiler_47.dll','dxcompiler.dll','electron_wer.dll','ffmpeg.dll','vk_swiftshader.dll','vulkan-1.dll',
  'locales/en-US.pak','locales/zh-CN.pak','resources/app.asar','resources/Skymouse.exe',
  ...['index','terminal','types','interfaces','eventEmitter2','shared/conout','utils','windowsTerminal',
    'windowsPtyAgent','windowsConoutConnection','worker/conoutSocketWorker','conpty_console_list_agent']
    .map(name=>'resources/terminal/lib/'+name+'.js'),
  'resources/terminal/prebuilds/win32-x64/conpty.node',
  'resources/terminal/prebuilds/win32-x64/conpty_console_list.node'
])

class ReviewError extends Error {}
function check(ok,reason){if(!ok)throw new ReviewError(reason)}

function localDirectory(input){
  check(typeof input==='string'&&input.length&&!/^[\\/]{2}/.test(input),'Expected local QA directory')
  const dir=path.resolve(input)
  check(!/^[\\/]{2}/.test(dir)&&fs.lstatSync(dir).isDirectory(),'Expected plain local directory')
  return fs.realpathSync.native(dir)
}

function entry(root,name){
  const target=path.join(root,name)
  let file=root
  for(const part of name.split('/')){
    file=path.join(file,part)
    const info=fs.lstatSync(file,{throwIfNoEntry:false})
    if(!info)return null
    check(file===target?info.isFile():info.isDirectory(),'Unexpected link or file type')
  }
  return file
}

function readBuild(input){
  const root=localDirectory(input)
  function lines(name){
    const file=entry(root,'build/'+name)
    check(file&&fs.statSync(file).size<65536,'Missing or oversized installer manifest')
    const list=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n')
    check(list.length===programFiles.length,'Review installer file count')
    return list
  }
  const install=lines('files.iss'),restore=lines('rollback.iss')
  for(const [i,name] of programFiles.entries()){
    const rel=name.replaceAll('/','\\'),source='..\\out\\TechCode\\'+rel
    const dir=path.win32.dirname(rel)
    const dest=dir==='.'?'{app}':'{app}\\'+dir
    check(install[i]==='Source: "'+source+'"; DestDir: "'+dest+'"; Flags: ignoreversion','Review install entry '+(i+1))
    check(restore[i]==='  if not SaveProgramFile(\''+rel+'\', \'{#GetSHA256OfFile("'+source+'")}\') then Exit;','Review rollback entry '+(i+1))
  }
  const pkg=entry(root,'package.json')
  check(pkg&&fs.statSync(pkg).size<65536,'Expected build metadata')
  const {version,productName}=JSON.parse(fs.readFileSync(pkg,'utf8'))
  check(productName==='TechCode'&&/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version),'Expected TechCode build version')
  const dir=localDirectory(path.join(localDirectory(path.join(root,'out')),'TechCode'))
  const notice=entry(dir,'NOTICE.txt')
  check(notice&&fs.statSync(notice).size<=4*1024*1024,'Missing or oversized notices')
  check(fs.readFileSync(notice,'utf8').split(/\r?\n/,10).includes('https://github.com/Zeruik/TechCode/tree/v'+version),
    'Staged notices do not match the build version')
  return {dir,version}
}

function fingerprint(file,buffer,guard){
  const fd=fs.openSync(file,'r')
  try{
    const start=fs.fstatSync(fd,{bigint:true})
    const hash=createHash('sha256')
    let size=0
    for(;;){
      guard()
      const n=fs.readSync(fd,buffer,0,buffer.length,null)
      if(!n)break
      hash.update(buffer.subarray(0,n))
      size+=n
    }
    const end=fs.lstatSync(file,{bigint:true})
    check(end.isFile()&&BigInt(size)===start.size&&['size','dev','ino','mtimeNs','ctimeNs'].every(k=>end[k]===start[k]),'File changed during review')
    return {size,sha256:hash.digest('hex')}
  }finally{fs.closeSync(fd)}
}

export function reviewUpgrade(before,candidate,mode='plan',after,guard=()=>{}){
  guard()
  check(mode==='plan'?after===undefined:['rollback','upgrade'].includes(mode)&&after,'Invalid review arguments')
  const builds=[readBuild(before),readBuild(candidate)]
  const roots=builds.map(b=>b.dir)
  const [oldVersion,newVersion]=builds.map(b=>b.version)
  if(after)roots.push(localDirectory(after))
  check(new Set(roots.map(dir=>dir.toLowerCase())).size===roots.length,'Use independent copies for each stage')
  const order=v=>v.split('.').reduce((sum,n)=>sum*10000+Number(n),0)
  check(order(newVersion)>order(oldVersion),'Expected a newer candidate')
  const buffer=Buffer.alloc(256*1024)
  const digests=roots.map(()=>createHash('sha256'))
  const changes=[],mismatches=[]
  let backupBytes=0
  for(const name of programFiles){
    const [old,next,actual]=roots.map((root,i)=>{
      const file=entry(root,name)
      const result=file?fingerprint(file,buffer,guard):null
      check(i===2||result?.size>0,'Missing or empty reference file '+name)
      digests[i].update(name+'\0'+(result?.sha256??'missing')+'\n')
      return result
    })
    if(old.sha256!==next.sha256){
      changes.push({name,old,next})
      backupBytes+=old.size
    }
    if(after&&actual?.sha256!==(mode==='rollback'?old:next).sha256){
      const found=!actual?'missing':actual.sha256===next.sha256?'still-new':actual.sha256===old.sha256?'still-old':'other-bytes'
      mismatches.push({name,found})
    }
  }
  check(changes.length,'No upgrade differences in reference files')
  const [oldDigest,newDigest,actualDigest]=digests.map(h=>h.digest('hex'))
  return {mode,oldVersion,newVersion,files:programFiles.length,unchanged:programFiles.length-changes.length,backupBytes,oldDigest,newDigest,changes,
    ...(after?{actualDigest,mismatches,filesMatch:mismatches.length===0}:{})}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const args=process.argv.slice(2)
    check(args.length===2||args.length===4&&['rollback','upgrade'].includes(args[2]),
      'Usage: node tools/review-windows-upgrade.mjs <old-build> <new-build> [rollback|upgrade <post-install-copy>]')
    const report=reviewUpgrade(args[0],args[1],args[2],args[3],()=>check(os.freemem()>=1450*1024**2,'Paused for low memory'))
    console.log(JSON.stringify(report,null,2))
    if(report.filesMatch===false)process.exitCode=1
  }catch(error){
    console.error(error instanceof ReviewError?error.message:'Cannot read isolated QA inputs')
    process.exitCode=2
  }
}
