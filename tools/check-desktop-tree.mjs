// Check the staged Git tree. Never print a secret or its surrounding source.
import {execFileSync} from 'node:child_process'
import {validImage} from './review-artwork.mjs'
const git=(...args)=>execFileSync('git',args,{maxBuffer:100*1024*1024,encoding:'utf8'})
const errors=[]
const allowed=/^(?:(?:src|assets|tools|tests|docs)\/|companion\/channel\.mjs$|\.github\/workflows\/desktop\.yml$|(?:README(?:\.en)?|CHANGELOG|CONTRIBUTING|LICENSE\.scope)\.md$|LICENSE$|package(?:-lock)?\.json$|\.git(?:ignore|attributes)$)/
const forbidden=/(^|\/)(?:node_modules|vault\.json|Data|chats|update-state\.json|\.env(?:\..*)?|\.cloudflare|\.wrangler|\.gitcredentials)(?:\/|$)|\.(?:apk|aab|ipa|keystore|pfx|mobileprovision|jks|dpapi|env|p12|p8|pem|key|sqlite3?|map|bundle)$/i
const identifiers=/\b(?:sk-(?:proj-)?[a-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[a-z0-9_]{40,}|AKIA[A-Z0-9]{16})\b|-----BEGIN (?:EC |RSA |OPENSSH )?PRIVATE KEY-----|techcode-link-[a-f0-9]{12}\.[a-z0-9-]+\.workers\.dev|(?:phone|host)\.[a-f0-9]{64}\.[0-9]{13}\.[A-Za-z0-9_-]{86}/i
const files=git('ls-files','-s','-z').split('\0').filter(Boolean).map(line=>{
  const [meta,name]=line.split('\t')
  const [mode,hash,stage]=meta.split(' ')
  if(stage!=='0'||!['100644','100755'].includes(mode)||!allowed.test(name)||forbidden.test(name))errors.push('review staged path: '+name)
  return {name,hash}
})
if(!errors.length){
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
      if(!validImage(name,content))errors.push('review artwork format or metadata: '+name)
      continue
    }
    if(content.includes(0)||identifiers.test(content.toString('utf8')))errors.push('review staged content: '+name)
  }
}
if(errors.length){console.error(errors.join('\n'));process.exitCode=1}
else console.log(files.length+' public desktop entries checked. Review binary resources separately.')
