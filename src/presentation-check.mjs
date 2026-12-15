import path from 'node:path'
import {spawn as start} from 'node:child_process'
import {inspectOffice} from './office-intent.mjs'
import {sha,xml} from './office-parts.mjs'
import {wpsProbe} from './presentation-probe.win.mjs'

const states=new Set(['elevated','unavailable','untrusted','interrupted','changed','busy','wrongTarget','unreadable','mismatch','verified'])
const graphics=/^ppt\/media\/[a-z0-9_-]+\.(?:png|jpe?g)$/i
const markup=/^(?:\[Content_Types\]\.xml|_rels\/\.rels|docProps\/(?:app|core|custom)\.xml|ppt\/(?:_rels\/presentation\.xml\.rels|(?:presentation|viewProps|presProps|tableStyles)\.xml|(?:slideLayouts|slideMasters|notesSlides|notesMasters|slides|theme)\/(?:[a-zA-Z]+\d+\.xml|_rels\/[a-zA-Z]+\d+\.xml\.rels)))$/
const allowedRelationship=/\/(?:officeDocument|core-properties|extended-properties|custom-properties|slideMaster|slideLayout|notesMaster|notesSlide|slide|theme|viewProps|presProps|tableStyles|image)$/

// Stricter than our built-in readback. A locally modified file never
// qualifies just because WPS can open its extension. No link or executable
// part may be passed on. Unsupported packages stay in structural review.
function portable(parts){
  for(const [name,data] of Object.entries(parts)){
    if(graphics.test(name)){
      if(/\.png$/i.test(name)?data.length<24||data[0]!==137||data[1]!==80||data[2]!==78||data[3]!==71:
        data.length<8||data[0]!==255||data[1]!==216||data[2]!==255)return false
      continue
    }
    if(!markup.test(name))return false
    if(name.endsWith('.rels')){
      for(const r of xml(data,'Relationships').children){
        if(r.name!=='Relationship'||!allowedRelationship.test(r.attrs.Type||'')||
          !/^[a-z0-9./_-]+$/i.test(r.attrs.Target)||r.attrs.Target.includes('//'))return false
      }
      continue
    }
    const text=new TextDecoder('utf-8',{fatal:true}).decode(data)
    if(/<!(?:DOCTYPE|ENTITY)|<(?:[\w.-]+:)?(?:oleObj|control|legacyDrawing|hlinkClick|hlinkHover|action|videoFile|audioFile|embeddedFont|webVideoPr)\b|<!\[CDATA\[|<\?(?!xml\s)/i.test(text))return false
  }
  return true
}

export function presentationTarget(raw,receipt,page,key){
  if(!receipt?.verified||receipt.sha256!==sha(raw)||receipt.object!==key||receipt.checked?.length)return null
  if(!Number.isSafeInteger(page)||page<1||typeof key!=='string'||!/^\d{1,10}\/\d{1,10}$/.test(key))return null
  const {parts,view}=inspectOffice(raw,'pptx',page)
  if(!portable(parts))return null
  const matches=view.items.filter(item=>item.key===key)
  if(matches.length!==1)return null
  const item=matches[0],[slide,shape]=key.split('/').map(Number)
  const brief={sha256:receipt.sha256,total:view.total,page,slide,shape}
  if(item.edit==='replace'&&typeof item.text==='string'&&item.text&&!/[\r\n]/.test(item.text)){
    return {...brief,kind:'text',textDigest:sha(item.text)}
  }
  if(item.edit==='move'&&item.rect){
    const {x,y,w,h}=item.rect
    return {...brief,kind:'picture',Left:x,Top:y,Width:w,Height:h}
  }
  return null
}

// One desktop-only, explicitly confirmed read. Check the caller and output
// again after finding the program and again before opening the copy. No
// invocation from the agent, account link, mobile peer or automatic startup.
export function verifyPresentation({target,valid,signal,onPhase,launch=start,home=process.env.SystemRoot,timeout=30000}){
  const report=(status,started=false,opened=false)=>({status,started,opened})
  if(!target||!home||!path.win32.isAbsolute(home))return Promise.resolve(report('unavailable'))
  if(signal.aborted||!valid())return Promise.resolve(report('interrupted'))
  const system=path.win32.join(home,'System32')
  const executable=path.win32.join(system,'WindowsPowerShell','v1.0','powershell.exe')
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
    /^(?:localappdata|appdata|programdata|programfiles(?:\(x86\))?|commonprogramfiles(?:\(x86\))?|systemdrive|systemroot|userprofile|windir|temp|tmp|username|homedrive|homepath|os)$/i.test(key)))
  env.Path=system+';'+path.win32.dirname(executable)
  let child
  try{
    child=launch(executable,['-NoLogo','-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(wpsProbe,'utf16le').toString('base64')],
      {windowsHide:true,cwd:system,env,stdio:['pipe','pipe','ignore']})
  }catch{return Promise.resolve(report('unavailable'))}
  return new Promise(resolve=>{
    let line='',ready=false,started=false,opened=false,result='',done=false
    const cancel=()=>finish('interrupted')
    const timer=setTimeout(()=>finish('timedOut'),timeout)
    function finish(state){
      if(done)return
      done=true
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
      // Never kill WPS or change a user window. Only our own helper is
      // bounded. Its failure is reported as unverified, never retried.
      child.stdin.destroy()
      if(child.exitCode==null){try{child.kill()}catch{}}
      resolve(report(state,started,opened))
    }
    function handle(value){
      if(done)return
      if(result||!value)return finish('interrupted')
      if(value==='ready'&&!ready){
        if(!valid())return cancel()
        ready=true
        child.stdin.write(Buffer.from(JSON.stringify(target)).toString('base64')+'\n')
      }else if(value==='started'&&ready&&!started){
        if(!valid())return cancel()
        started=true
        onPhase('started')
        child.stdin.end('open\n')
      }else if(value==='opened'&&started&&!opened){
        opened=true
        onPhase('opened')
      }else if(states.has(value)&&(value!=='verified'||opened))result=value
      else cancel()
    }
    child.stdout.setEncoding('utf8')
    child.stdout.on('data',chunk=>{
      if(done)return
      const parts=(line+chunk).split(/\r?\n/)
      line=parts.pop()
      if(line.length>80)return cancel()
      try{for(const part of parts)handle(part)}catch{cancel()}
    })
    child.on('error',()=>finish('unavailable'))
    child.stdin.on('error',cancel)
    child.stdout.on('error',cancel)
    child.once('close',code=>{
      if(done)return
      if(code!==0||line||!result)return cancel()
      try{finish(result==='verified'&&!valid()?'changed':result)}
      catch{finish('changed')}
    })
    signal.addEventListener('abort',cancel,{once:true})
    if(signal.aborted)cancel()
  })
}
