// Check the staged Git tree. Never print a secret or its surrounding source.
import {homedir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {validImage} from './review-artwork.mjs'
const git=(...args)=>execFileSync('git',args,{maxBuffer:100*1024*1024,encoding:'utf8'})
const errors=[]
const allowed=/^(?:(?:src|assets|tools|tests|docs)\/|companion\/channel\.mjs$|\.github\/workflows\/desktop\.yml$|(?:README(?:\.en)?|CHANGELOG|CONTRIBUTING|LICENSE\.scope)\.md$|LICENSE$|package(?:-lock)?\.json$|\.git(?:ignore|attributes)$)/
const forbidden=/(^|\/)(?:node_modules|vault\.json|Data|chats|update-state\.json|\.env(?:\..*)?|\.cloudflare|\.wrangler|\.gitcredentials)(?:\/|$)|\.(?:apk|aab|ipa|keystore|pfx|mobileprovision|jks|dpapi|env|p12|p8|pem|key|sqlite3?|map|bundle)$/i
const identifiers=/\b(?:sk-(?:proj-)?[a-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[a-z0-9_]{40,}|AKIA[A-Z0-9]{16})\b|-----BEGIN (?:EC |RSA |OPENSSH )?PRIVATE KEY-----|techcode-link-[a-f0-9]{12}\.[a-z0-9-]+\.workers\.dev|(?:phone|host)\.[a-f0-9]{64}\.[0-9]{13}\.[A-Za-z0-9_-]{86}/i
const home=homedir().replace(/\\/g,'/').toLowerCase()
function sensitive(s){
  return identifiers.test(s)||(home.length>4&&s.replace(/\\+/g,'/').toLowerCase().includes(home+'/'))
}
const args=process.argv.slice(2)
if(args.length&&(args.length!==2||args[0]!=='--since'||!/^[0-9a-f]{40}$/.test(args[1])))throw Error('Expected --since <full base commit>')
const files=[]
const seen=new Set()
function add(mode,hash,name){
  if(!['100644','100755'].includes(mode)||!allowed.test(name)||forbidden.test(name)||/[\0-\x1f\x7f\\]/.test(name)){
    errors.push('review path for object '+hash.slice(0,12))
    return
  }
  const id=hash+' '+name
  if(!seen.has(id)){files.push({name,hash});seen.add(id)}
}
for(const line of git('ls-files','-s','-z').split('\0').filter(Boolean)){
  const tab=line.indexOf('\t')
  const [mode,hash,stage]=line.slice(0,tab).split(' ')
  if(stage!=='0'||tab<0)throw Error('Unresolved staged entry')
  add(mode,hash,line.slice(tab+1))
}
if(args.length){
  // A deletion at the tip does not remove earlier blobs from a public push.
  // Inspect each added, renamed or modified path including both sides of merges.
  const base=args[1],range=base+'..HEAD'
  git('merge-base','--is-ancestor',base,'HEAD')
  const pairs=git('log','--raw','--no-abbrev','-z','--format=','-m','--no-renames','--diff-filter=AMT',range).split('\0')
  if(pairs.pop()!=='')throw Error('Truncated history')
  for(let i=0;i<pairs.length;i+=2){
    const m=/^:\d{6} (\d{6}) [0-9a-f]{40} ([0-9a-f]{40}) [AMT]$/.exec(pairs[i])
    if(!m||!pairs[i+1])throw Error('Invalid history entry')
    add(m[1],m[2],pairs[i+1])
  }
  const log=git('log','--format=%H%x00%B','-z',range).split('\0')
  if(log.pop()!==''||log.length%2)throw Error('Truncated history messages')
  for(let i=0;i<log.length;i+=2)if(sensitive(log[i+1]))errors.push('review message for '+log[i].slice(0,12))
  console.log(log.length/2+' commit messages and historical changes checked.')
}
if(!errors.length&&files.length){
  const inputs=files.filter(({name})=>!(/\.(?:icns|jpe?g|woff2?|ttf)$/i.test(name)))
  const results=execFileSync('git',['cat-file','--batch'],{input:inputs.map(f=>f.hash+'\n').join(''),maxBuffer:128*1024*1024})
  let at=0
  for(const {name,hash} of inputs){
    const e=results.indexOf(10,at)
    const [id,type,n]=results.subarray(at,e).toString('ascii').split(' ')
    if(id!==hash||type!=='blob'||!Number.isSafeInteger(+n))throw Error('Unexpected staged entry')
    const content=results.subarray(e+1,e+1+Number(n))
    at=e+Number(n)+2
    if(/\.(?:ico|png|webp)$/i.test(name)){
      if(!validImage(name,content))errors.push('review artwork format or metadata for '+hash.slice(0,12))
      continue
    }
    if(content.includes(0)||sensitive(content.toString('utf8')))errors.push('review content for object '+hash.slice(0,12))
  }
}
if(errors.length){console.error(errors.join('\n'));process.exitCode=1}
else console.log(files.length+' public desktop entries checked. Review binary resources separately.')
