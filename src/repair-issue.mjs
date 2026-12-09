import fs from 'node:fs'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {repo,sem} from './update-feed.mjs'
import {cases,occurrence} from './repair-options.mjs'
import {hasSecret} from './providers.mjs'

export const cannotPost='无法确认提交结果。请先检查仓库的问题列表，避免重复提交。'
export const loginRequired='请使用已登录的 GitHub CLI，或在 GitHub 网页上提交。'
export const issueURL='https://github.com/'+repo+'/issues'
const login=/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i
const value=(table,k)=>typeof k==='string'&&Object.hasOwn(table,k)
// Generate the public message from fixed choices plus an optional user-written
// note. The note is shown in the preview before submission and is rejected when
// it looks like it contains a credential.
// Reject control characters and bidi overrides in the optional public note.
const controlChar=ch=>{const c=ch.codePointAt(0);return c<32&&c!==9&&c!==10&&c!==13||c===127||c>=0x202a&&c<=0x202e||c>=0x2066&&c<=0x2069}
export function publicIssue(version,platform,arch,kind,frequency,detail=''){
  const hosts={win32:'Windows',linux:'Linux',darwin:'macOS'}
  if(!sem.test(version)||!value(hosts,platform)||!['x64','arm64'].includes(arch)||!value(cases,kind)||!value(occurrence,frequency))throw Error('请检查反馈选项。')
  if(typeof detail!=='string'||detail.length>2000||[...detail].some(controlChar)||hasSecret(detail))throw Error('请检查补充说明，移除凭据或控制字符后重试。')
  detail=detail.trim()
  const title='[Bug] '+cases[kind].title+' · v'+version
  const body=cases[kind].label+'\n\n| TechCode | OS | Frequency |\n|---|---|---|\n| '+version+' | '+hosts[platform]+' '+arch+' | '+frequency+' |'+
    (detail?'\n\n## 补充说明\n\n'+detail:'')
  return {title,body}
}
export const reportURL=publicReport=>issueURL+'/new?'+new URLSearchParams(publicReport)
export function ghBinary(){
  const paths=process.platform==='win32'?[path.join(process.env.ProgramFiles||'C:\\Program Files','GitHub CLI','gh.exe')]:['/usr/bin/gh','/usr/local/bin/gh']
  return paths.find(f=>{
    try{
      if(!path.isAbsolute(f)||f.startsWith('\\\\')||path.relative(f,fs.realpathSync.native(f)))return false
      const s=fs.lstatSync(f);return s.isFile()&&s.size>1024*1024&&!s.isSymbolicLink()
    }catch{return false}
  })
}
// Invoke the installed CLI with fixed arguments; TechCode never reads a token.
// Ignore repository aliases, account overrides, token environment and prompt input.
function cli(file,args,body){
  return new Promise((resolve,reject)=>{
    const env={GH_HOST:'github.com',GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1',GH_NO_EXTENSION_UPDATE_NOTIFIER:'1',NO_COLOR:'1'}
    for(const k of ['SystemRoot','WINDIR','APPDATA','LOCALAPPDATA','USERPROFILE','HOME','XDG_RUNTIME_DIR','DBUS_SESSION_BUS_ADDRESS'])if(process.env[k])env[k]=process.env[k]
    const fail=()=>reject(Error(body?cannotPost:loginRequired))
    const proc=execFile(file,['api','--hostname','github.com',...args],
      {env,cwd:path.dirname(file),windowsHide:true,shell:false,encoding:'utf8',timeout:20000,maxBuffer:16000},
      (err,out)=>err?fail():resolve(out.trim()))
    proc.stdin.on('error',fail);proc.stdin.end(body?JSON.stringify(body):'')
  })
}
export class IssueClient{
  constructor({binary=ghBinary,run=cli,open,isolated=false}={}){Object.assign(this,{binary,run,open,isolated})}
  available(){return !this.isolated&&!!this.binary()}
  async account(){
    const file=this.available()&&this.binary()
    if(!file)throw Error(loginRequired)
    const name=await this.run(file,['user','--jq','.login'])
    if(!login.test(name))throw Error(loginRequired)
    return {name,file}
  }
  async send({message,direct,account}){
    if(this.isolated)throw Error(loginRequired)
    if(!direct){await this.open(reportURL(message));return {draft:true}}
    const current=await this.account()
    if(current.name!==account.name||current.file!==account.file)throw Error(loginRequired)
    const url=await this.run(current.file,['--method','POST','repos/'+repo+'/issues','--input','-','--jq','.html_url'],message)
    if(!url.startsWith(issueURL+'/')||!/^[1-9]\d{0,9}$/.test(url.slice(issueURL.length+1)))throw Error(cannotPost)
    return {number:+url.slice(issueURL.length+1)}
  }
}
