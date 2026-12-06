import path from 'node:path'
import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {unzipSync} from 'fflate'
import {parse} from 'jsonc-parser'
import {read,put} from './store.mjs'
import {extensionId} from './editor.mjs'
import {hasSecret} from './providers.mjs'

const invalid='只支持可验证的独立配色主题。'
const network='无法连接 Open VSX，请检查网络和代理。'
const changed='版本已改变，请重新检查。'
const base='https://open-vsx.org/api/'
const limit=12*1024*1024
function check(ok){if(!ok)throw Error(invalid)}
const sensitive=s=>hasSecret(s)||/(sk-|key_|AKIA|gh[pousr]_|github_pat_|xox[baprs]-|AIza)/i.test(s)
export function marketQuery(q){
  if(typeof q!=='string'||!/^[-\p{L}\p{N}_+. ]{0,120}$/u.test(q)||sensitive(q)||/[a-z0-9]{40}/i.test(q))
    throw Error('请检查搜索内容。')
  return q.trim()
}
function ident(id){
  check(extensionId(id)&&!sensitive(id))
  return id.replace('.','/')
}
function stable(v){
  check(typeof v==='string'&&/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(v))
  return v
}
function newer(v,old){
  if(!old)return true
  const a=stable(v).split('.'),b=stable(old).split('.')
  for(let i=0;i<3;i++)if(+a[i]!==+b[i])return +a[i]>+b[i]
  return false
}
export function cdn(url){
  try{
    const u=new URL(url)
    return u.origin==='https://openvsx.eclipsecontent.org'&&!u.username&&!u.password
  }catch{return false}
}
export function registry(net){
  // Separate nonpersistent network session, fixed origin and CDN, no credentials.
  return (route,max=1024*1024)=>new Promise((resolve,reject)=>{
    const url=base+route
    check(new URL(url).href.startsWith(base))
    const req=net.request({url,partition:'techcode-extensions',credentials:'omit',redirect:'manual'})
    let ended=false,redirect=false,size=0
    const parts=[]
    function fail(){
      if(ended)return
      ended=true;clearTimeout(timer);reject(Error(network));req.abort()
    }
    const timer=setTimeout(fail,30000)
    req.on('error',fail)
    req.on('redirect',(_,method,target)=>{
      if(!redirect&&route.includes('/file/')&&cdn(target)){redirect=true;req.followRedirect()}
      else fail()
    })
    req.on('response',res=>{
      res.on('error',fail);res.on('aborted',fail);res.on('close',fail)
      if(res.statusCode!==200)return fail()
      res.on('data',chunk=>{if((size+=chunk.length)>max)fail();else if(!ended)parts.push(chunk)})
      res.on('end',()=>{
        if(!ended){ended=true;clearTimeout(timer);resolve(Buffer.concat(parts,size))}
      })
    })
    req.end()
  })
}
const plain=(s,n=96)=>typeof s==='string'?s.slice(0,n).replace(/[\p{Cc}\p{Cf}]/gu,' '):''
const hex=s=>typeof s==='string'&&/^#(?:[\da-f]{6}|[\da-f]{8})$/i.test(s)
function card(x){
  const id=x.namespace+'.'+x.name
  ident(id);stable(x.version)
  return {id,name:plain(x.displayName)||id,description:plain(x.description,320),version:x.version}
}
const tokens=new Map(Object.entries({
  'constant.numeric':'number','entity.name.type':'type','entity.name.function':'function',
  'storage':'keyword','keyword':'keyword','constant':'constant','string':'string','comment':'comment',
  'variable':'variable','entity.name.tag':'tag','entity.other.attribute-name':'attribute.name','punctuation':'delimiter',
  'support.type':'type','invalid':'invalid'
}))
function rules(raw){
  const out=new Map()
  for(const t of raw?.slice?.(0,1500)||[]){
    if(!hex(t?.settings?.foreground))continue
    const scopes=typeof t.scope==='string'?t.scope.split(','):Array.isArray(t.scope)?t.scope:[]
    for(const v of scopes.slice(0,50)){
      const key=plain(v).trim()
      for(const [kind,token] of tokens)if(key===kind||key.startsWith(kind+'.')){
        if(!out.has(token)||key===kind)out.set(token,{token,foreground:t.settings.foreground.slice(1,7)})
        break
      }
    }
  }
  return [...out.values()]
}
function palette(theme){
  // Used on both import and load. No Markdown, fonts, scripts, arbitrary keys or CSS.
  const label=plain(theme.label),base=theme.base==='vs'?'vs':'vs-dark'
  const colors=Object.fromEntries(Object.entries(theme.colors||{}).filter(([k,v])=>
    /^(?:editor[a-zA-Z]*|minimap|diffEditor|scrollbarSlider|list)\.[a-zA-Z][a-zA-Z0-9.]{0,65}$/.test(k)&&hex(v)).slice(0,280))
  const rules=(theme.rules||[]).slice(0,48).filter(t=>[...tokens.values()].includes(t.token)&&hex('#'+t.foreground))
    .map(t=>({token:t.token,foreground:String(t.foreground).slice(0,6)}))
  check(label&&(Object.keys(colors).length||rules.length))
  return {base,inherit:true,colors,rules,label}
}
function archive(buffer,include){
  const seen=new Set()
  let size=0
  const files=unzipSync(buffer,{filter:f=>{
    check(!seen.has(f.name)&&seen.size<8000&&!/(?:^|\/)\.\.(?:\/|$)|[:\\]|^\//.test(f.name))
    seen.add(f.name)
    if(!include(f.name))return false
    size+=f.originalSize
    check(f.size<1500000&&f.originalSize<1500000&&size<6000000&&(f.compression!==0||f.size===f.originalSize))
    return true
  }})
  return Object.fromEntries(Object.entries(files).map(([k,v])=>[k,Buffer.from(v).toString('utf8')]))
}
export function readThemes(buffer,entry,hash){
  try{
    check(buffer.length<=limit&&createHash('sha256').update(buffer).digest('hex')===hash)
    const docs=archive(buffer,n=>/^extension\/(?:package\.json|licen[cs]e(\.md|\.txt)?)$/i.test(n))
    const m=JSON.parse(docs['extension/package.json'])
    check((m.publisher+'.'+m.name).toLowerCase()===entry.id.toLowerCase()&&m.version===entry.version)
    check(!m.main&&!m.browser&&!m.extensionDependencies?.length&&!m.extensionPack?.length)
    const themes=m.contributes?.themes
    check(Array.isArray(themes)&&themes.length&&themes.length<=48)
    const paths=themes.map(t=>{
      const filename=t.path.replace(/^\.\//,'')
      check(/^[\w .\/-]{1,180}\.json$/.test(filename)&&!filename.startsWith('/')&&!filename.includes('..'))
      return 'extension/'+filename
    })
    const files=archive(buffer,n=>paths.includes(n))
    const palettes=themes.map((t,i)=>{
      const errors=[],x=parse(files[paths[i]],errors,{allowTrailingComma:true})
      check(!errors.length&&!x.include&&(!x.tokenColors||Array.isArray(x.tokenColors)))
      return palette({label:t.label||entry.name,base:t.uiTheme,colors:x.colors,rules:rules(x.tokenColors)})
    })
    delete docs['extension/package.json']
    const notice=Object.values(docs)[0]||''
    check(notice.length<64000)
    return {...entry,hash,license:plain(m.license)||'—',notice,palettes}
  }catch{throw Error(invalid)}
}

export class EditorPacks{
  constructor(dir,get){
    this.file=path.join(dir,'editor-packs.json');this.get=get
  }
  data(){
    const s=fs.lstatSync(this.file,{throwIfNoEntry:false})
    check(!s||s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=limit)
    const data=read(this.file,{rows:[]})
    for(const row of data.rows){
      ident(row.id);stable(row.version)
      row.palettes=row.palettes.map(palette)
    }
    return data
  }
  view(){
    const {rows,active}=this.data()
    const theme=rows.find(r=>r.id===active?.id)?.palettes[active?.index]
    return {active,theme,items:rows.map(({palettes,...r})=>({...r,labels:palettes.map(p=>p.label)}))}
  }
  async search(query){
    const data=JSON.parse(await this.get('-/search?category=Themes&size=36&query='+encodeURIComponent(marketQuery(query))))
    return data.extensions.slice(0,36).flatMap(x=>{try{return [card(x)]}catch{return []}})
  }
  async review({id,version}){
    this.pending=null
    const item=card(JSON.parse(await this.get(ident(id)+'/latest')))
    check(item.id===id)
    if(version&&version!==item.version)throw Error(changed)
    const old=this.data().rows.find(r=>r.id===id)
    if(!newer(item.version,old?.version))return null
    const file=ident(id)+'/'+item.version+'/file/'+id+'-'+item.version
    const hash=(await this.get(file+'.sha256',256)).toString().trim().toLowerCase()
    check(/^[a-f0-9]{64}$/.test(hash))
    const pack=readThemes(await this.get(file+'.vsix',limit),item,hash)
    const token=randomUUID()
    this.pending={pack,token,old:old?.hash,time:Date.now()}
    return {...pack,token}
  }
  change({type,id,index,token,hash}){
    const data=this.data(),old=data.rows.find(r=>r.id===id)
    if(type==='install'){
      const p=this.pending
      this.pending=null
      if(!p||p.token!==token||p.pack.id!==id||p.old!==old?.hash||Date.now()-p.time>300000)throw Error(changed)
      if(old){
        if(data.active?.id===id){
          const label=old.palettes[data.active.index].label
          const index=p.pack.palettes.findIndex(t=>t.label===label)
          data.active=index<0?null:{id,index}
        }
        data.rows.splice(data.rows.indexOf(old),1)
      }
      data.rows.unshift(p.pack)
    }else if(type==='reset')data.active=null
    else{
      if(!old||old.hash!==hash)throw Error(changed)
      if(type==='remove'){
        data.rows.splice(data.rows.indexOf(old),1)
        if(data.active?.id===id)data.active=null
      }else{
        check(type==='use'&&Number.isInteger(index)&&old.palettes[index])
        data.active={id,index}
      }
    }
    check(data.rows.length<=50&&Buffer.byteLength(JSON.stringify(data))<=limit)
    put(this.file,data)
    return this.view()
  }
}
