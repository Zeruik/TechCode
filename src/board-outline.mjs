import {checkMedia,checkSecrets} from './attachments.mjs'
import {boardManifest,sha} from './office-parts.mjs'

const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
function label(value){
  if(typeof value!=='string'||!value.trim()||value.length>80||
    /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069/\\<>]/u.test(value))return null
  try{checkSecrets(value)}catch{return null}
  return value.trim()
}

// Return a bounded projection, never the archive's paths, scripts or raw JSON.
export function boardOutline(input){
  const [{name,raw}]=checkMedia([input])
  if(!/\.epro$/i.test(name)||!raw)throw Error('附件格式不正确。')
  const bytes=Buffer.from(raw,'base64')
  const digest=sha(bytes)
  try{
    const text=/^\s*\{/u.test(bytes.subarray(0,64).toString('utf8'))
    const manifest=text?(bytes.length>512*1024?{oversized:true}:
      {text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)}):boardManifest(bytes)
    if(!manifest)return {digest,issue:'format'}
    if(manifest.oversized)return {digest,issue:'limit'}
    const data=JSON.parse(manifest.text.replace(/^\uFEFF/,''))
    if(!record(data)||!record(data.schematics)||!record(data.pcbs))return {digest,issue:'format'}
    const schemes=Object.values(data.schematics),pcbs=Object.values(data.pcbs)
    if(!schemes.every(s=>record(s)&&typeof s.name==='string'&&Array.isArray(s.sheets))||
      !pcbs.every(p=>typeof p==='string'))return {digest,issue:'format'}
    return {digest,schematics:schemes.length,pages:schemes.reduce((n,s)=>n+s.sheets.length,0),
      pcbs:pcbs.length,schematicLabels:schemes.slice(0,4).map(s=>label(s.name)).filter(Boolean),
      pcbLabels:pcbs.slice(0,4).map(label).filter(Boolean)}
  }catch{return {digest,issue:'unreadable'}}
}
