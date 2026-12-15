import {listPackage,extractFile,statFile} from '@electron/asar'
import os from 'node:os'
import {createHash} from 'node:crypto'

// Check actual release bytes after ASAR assembly. Never reflect matched values,
// text, developer home directories or unexpected filenames into build logs.
const formats=/^[a-z0-9][a-z0-9._-]*\.(?:m?js|cjs|html|css|json|txt|png|webp|svg|ico)$/i
const privateName=/^(?:vault|credentials|preferences|state|history|schedules|update-state|local[ _-]state|chats?|secret|profile)(?:[.-]|$)/i
const token=/\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[a-z0-9_]{40,}|AKIA[A-Z0-9]{16})\b|-----BEGIN (?:EC |RSA |OPENSSH )?PRIVATE KEY-----|(?:phone|host)\.[a-f0-9]{64}\.[0-9]{13}\.[A-Za-z0-9_-]{86}/i
const mapping=/(?:^|\n)\s*\/\/[#@]\s*sourceMappingURL=(?:file:|data:|[a-z]:|\/)/i
const fail=reason=>{throw Error('Desktop payload rejected ('+reason+')')}
function normalize(text){return text.replace(/\\+/g,'/').toLowerCase()}
export function reviewPayload(file,version,expected){
  const entries=listPackage(file)
  const names=new Map(),home=normalize(os.homedir())
  const expectedNames=expected?new Set(expected):null
  const summary={files:0,text:0,images:0,digest:''}
  const sha=createHash('sha256')
  for(const entry of entries){
    const name=entry.replace(/^[/\\]/,'')
    const lower=name.toLowerCase()
    if(!formats.test(name)||privateName.test(name)||names.has(lower)||expectedNames&&!expectedNames.has(name))fail('file set')
    names.set(lower,name)
    const info=statFile(file,name,false)
    if(info.unpacked||info.link||info.files||info.size>96*1024*1024)fail('external or oversized entry')
    const bytes=extractFile(file,name)
    if(bytes.length!==info.size)fail('size')
    sha.update(name).update('\0'+bytes.length+'\0').update(bytes)
    summary.files++
    if(/\.(?:webp|png|ico)$/i.test(name)){
      if(!validImage(name,bytes))fail('image or metadata')
      summary.images++
      continue
    }
    const text=bytes.toString()
    if(text.includes('\0')||token.test(text)||mapping.test(text))fail('private data or sourcemap')
    if(home.length>2&&normalize(text).includes(home+'/'))fail('home directory')
    summary.text++
  }
  if(expectedNames&&(expectedNames.size!==names.size||[...expectedNames].some(n=>names.get(n.toLowerCase())!==n)))fail('missing file')
  for(const f of ['index.html','preload.cjs','package.json','main.mjs','ui.js','NOTICE.txt'])
    if(names.get(f.toLowerCase())!==f)fail('required file')
  const meta=JSON.parse(extractFile(file,'package.json').toString())
  if(meta.name!=='techcode'||meta.main!=='main.mjs'||meta.productName!=='TechCode'||meta.version!==version)fail('identity')
  const notices=extractFile(file,'NOTICE.txt').toString()
  if(!notices.includes('MPL-2.0')||!notices.includes('github.com/Zeruik/TechCode/tree/v'+version+'\n'))fail('license')
  summary.digest=sha.digest('hex')
  return summary
}

function validImage(name,b){
  // Inspect chunk boundaries. A compressed pixel stream can contain the
  // letters EXIF by chance, which is not a metadata chunk.
  if(/\.ico$/i.test(name))return b.length>=22&&b.readUInt32LE(0)===65536&&b.readUInt16LE(4)>0
  const png=/\.png$/i.test(name)
  let pos=png?8:12
  if(png?!b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):
    b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WEBP'||b.readUInt32LE(4)!==b.length-8)return false
  let pixels=false,end=false
  while(pos+8<=b.length){
    const len=png?b.readUInt32BE(pos):b.readUInt32LE(pos+4)
    const tag=png?pos+4:pos
    const kind=b.toString('ascii',tag,tag+4)
    if(['EXIF','eXIf','iTXt','tEXt','XMP ','zTXt'].includes(kind)||end)return false
    if(kind==='IEND')end=true
    if(png?kind==='IDAT':['VP8 ','VP8L','ANMF'].includes(kind))pixels=true
    pos+=len+(png?12:8+(len%2))
  }
  return pixels&&pos===b.length&&(!png||end)
}
