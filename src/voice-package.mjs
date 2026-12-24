// Optional local Chinese verifier. Only data files from a pinned release;
// no plugin, shell command, post-install script or user-supplied URL.
import {createReadStream,promises as fs} from 'node:fs'
import {createHash} from 'node:crypto'
import {spawn} from 'node:child_process'
import path from 'node:path'

const name='sherpa-onnx-zipformer-ctc-zh-int8-2025-07-03'
export const packageURL='https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/'+name+'.tar.bz2'
const bytes=301377906
const archiveSHA='f3ad1814fea34c407eab0cc3df6f6b625419ac9a60d8aebd8efe772a8e85ef67'
const files=[
  ['tokens.txt',13366,'6fed8c6c248516f38e7faa19404b57413e8ce259f1cbc1fa4aebc86eac32fdfd'],
  ['model.int8.onnx',367074356,'e291b9c468b651e2697caa09bc684326c3addc6a019e78eb537cfd1a8248ca07']
]
const invalid=()=>Error('中文复核包校验失败，已保留基础通话。')
const offline=()=>Error('无法获取中文复核包，请检查网络或稍后重试。')
const location=dir=>path.join(dir,name)
async function validFolder(dir){
  const info=await fs.lstat(dir)
  if(!info.isDirectory()||info.isSymbolicLink())throw invalid()
}

export async function checkKit(dir,signal){
  const home=location(dir)
  await validFolder(home)
  for(const [file,size,digest] of files){
    signal.throwIfAborted()
    const target=path.join(home,file)
    const info=await fs.lstat(target)
    if(info.isSymbolicLink()||!info.isFile()||info.size!==size)throw invalid()
    const hash=createHash('sha256')
    for await(const buf of createReadStream(target,{signal}))hash.update(buf)
    if(hash.digest('hex')!==digest)throw invalid()
  }
  return {model:path.join(home,files[1][0]),tokens:await fs.readFile(path.join(home,files[0][0]),'utf8')}
}

export async function packageResponse(request,signal){
  let url=packageURL
  for(let i=0;i<=3;i++){
    const r=await request(url,{signal,redirect:'manual',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'})
    if(r.status===200&&r.body){
      const size=r.headers.get('content-length')
      if(!size||Number(size)===bytes)return r
    }
    await r.body?.cancel()
    if(![301,302,303,307,308].includes(r.status))throw offline()
    const next=new URL(r.headers.get('location'),url)
    if(next.username||next.password||next.hash||
      !['https://release-assets.githubusercontent.com','https://objects.githubusercontent.com'].includes(next.origin))throw offline()
    url=next.href
  }
  throw offline()
}

async function download(stage,request,signal,report){
  const file=path.join(stage,'speech.tar.bz2')
  const hash=createHash('sha256')
  const out=await fs.open(file,'wx',0o600)
  let received=0
  try{
    const response=await packageResponse(request,signal)
    for await(const chunk of response.body){
      signal.throwIfAborted()
      received+=chunk.byteLength
      if(received>bytes)throw invalid()
      hash.update(chunk)
      await out.writeFile(chunk)
      report('receiving',received,bytes)
    }
    if(received!==bytes||hash.digest('hex')!==archiveSHA)throw invalid()
    await out.sync()
  }finally{await out.close()}
  return file
}

async function unpack(stage,archive,signal){
  signal.throwIfAborted()
  const root=process.env.SystemRoot,system=path.join(root,'System32')
  await new Promise((resolve,reject)=>{
    // Extract exactly two data members to a fresh private folder, after
    // verifying the whole archive. Ignore readme, samples and training data.
    const child=spawn(path.join(system,'tar.exe'),['-xf',archive,...files.map(([file])=>name+'/'+file)],{
      cwd:stage,env:{SystemRoot:root,windir:root,Path:system},windowsHide:true,stdio:'ignore'
    })
    const stop=()=>child.kill()
    let failed=false
    signal.addEventListener('abort',stop,{once:true})
    child.on('error',()=>{failed=true})
    child.once('close',code=>{
      signal.removeEventListener('abort',stop)
      if(failed||code!==0||signal.aborted)reject(invalid())
      else resolve()
    })
  })
}

export async function prepareKit(dir,request,signal,report){
  const destination=location(dir)
  report('checking')
  try{
    await fs.lstat(destination)
  }catch(err){
    if(err.code!=='ENOENT')throw invalid()
    if(!request)return null
    const stage=await fs.mkdtemp(path.join(dir,'.voice-kit-'))
    try{
      report('receiving',0,bytes)
      const archive=await download(stage,request,signal,report)
      report('unpacking')
      await unpack(stage,archive,signal)
      await checkKit(stage,signal)
      signal.throwIfAborted()
      await fs.rename(location(stage),destination)
    }finally{
      // Never clean a supplied path, an existing cache or a whole tree.
      await fs.unlink(path.join(stage,'speech.tar.bz2')).catch(()=>{})
      for(const [file] of files)await fs.unlink(path.join(location(stage),file)).catch(()=>{})
      await fs.rmdir(location(stage)).catch(()=>{})
      await fs.rmdir(stage).catch(()=>{})
    }
  }
  report('checking')
  return checkKit(dir,signal)
}
