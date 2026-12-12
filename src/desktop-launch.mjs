// This is only the explicit desktop picker action. No browser URLs, shell,
// model-provided arguments, window activation or authority to control a window.
import {spawn as startProcess} from 'node:child_process'
import fs from 'node:fs/promises'
import {win32 as path} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'

const apps=[
  {id:'edge',name:'Microsoft Edge',processes:['msedge'],browser:'Microsoft\\Edge\\Application\\msedge.exe'},
  {id:'chrome',name:'Google Chrome',processes:['chrome'],browser:'Google\\Chrome\\Application\\chrome.exe'},
  {id:'notepad',name:'记事本',processes:['notepad'],system:'notepad.exe'},
  {id:'calculator',name:'计算器',processes:['calculatorapp','calculator','calc'],system:'calc.exe'}
]
export const desktopLaunchApps=Object.freeze(apps.map(({id,name})=>Object.freeze({id,name})))

const samePath=(a,b)=>a.toLowerCase()===b.toLowerCase()
async function installedPath(app,env,files){
  // Machine installations only. Never search PATH, a project folder, an app
  // execution alias in the user's profile, or a registry-provided command line.
  const windows=env.SystemRoot
  if(!/^[a-z]:\\Windows$/i.test(windows)||env.windir&&!samePath(env.windir,windows))return
  const roots=app.browser?[env.ProgramW6432,env.ProgramFiles,env['ProgramFiles(x86)']].filter(p=>
    /^[a-z]:\\Program Files(?: \(x86\))?$/i.test(p)):[path.join(windows,'System32')]
  for(const root of new Set(roots)){
    const file=path.join(root,app.browser||app.system)
    try{
      const stat=await files.lstat(file)
      if(stat.isFile()&&!stat.isSymbolicLink()&&samePath(await files.realpath(file),file))return file
    }catch{/* Try the other fixed system installation directory. */}
  }
}

function spawnApp(file,args){
  return new Promise((resolve,reject)=>{
    const child=startProcess(file,args,{cwd:path.dirname(file),shell:false,detached:true,stdio:'ignore',windowsHide:false})
    child.once('error',reject)
    child.once('spawn',()=>{child.unref();resolve()})
  })
}

function matches(app,row){
  const processName=row.app.toLowerCase().replace(/\.exe$/,'')
  if(app.processes.includes(processName))return true
  // Windows 10 can expose Calculator's UWP surface through ApplicationFrameHost.
  return app.id==='calculator'&&processName==='applicationframehost'&&/^(Calculator|计算器|小算盤)$/i.test(row.label)
}

function difference(before,after){
  // Picker IDs are random leases, not HWNDs. Only compare stable internal keys,
  // when available, or a conservative increase in the visible title multiset.
  const all=[...before,...after]
  if(all.every(r=>typeof r.windowKey==='string'&&r.windowKey)&&
    new Set(before.map(r=>r.windowKey)).size===before.length&&new Set(after.map(r=>r.windowKey)).size===after.length){
    const prior=new Set(before.map(r=>r.windowKey))
    const ids=after.filter(r=>!prior.has(r.windowKey)).map(r=>r.id)
    if(ids.length)return {status:ids.length===1?'opened':'ambiguous',ids}
    return null
  }
  if(after.length<=before.length)return null
  const existing=new Map()
  for(const row of after)existing.set(row.label,(existing.get(row.label)||0)+1)
  for(const row of before){
    if(!existing.get(row.label))return {status:'ambiguous',ids:[]}
    existing.set(row.label,existing.get(row.label)-1)
  }
  const ids=after.filter(r=>existing.get(r.label)>0).map(r=>r.id)
  if(ids.length!==after.length-before.length)return {status:'ambiguous',ids:[]}
  return {status:ids.length===1?'opened':'ambiguous',ids}
}

function snapshot(list){
  if(!Array.isArray(list)||list.some(r=>!r||typeof r.app!=='string'||typeof r.label!=='string'||typeof r.id!=='string'||!r.id)||
    new Set(list.map(r=>r.id)).size!==list.length)throw Error()
  return list.map(({app,label,id,monitor,windowKey})=>({app,label,id,monitor,windowKey}))
}

function cancelled(){
  return Object.assign(Error('已取消等待窗口。'),{name:'AbortError'})
}

// Dependency injection is confined to the module's construction, never IPC.
export function createDesktopLauncher({platform=process.platform,env=process.env,files=fs,spawn=spawnApp,pause=sleep}={}){
  return async function launch(id,options={}){
    const app=apps.find(a=>a.id===id)
    if(!app||!options||typeof options.listWindows!=='function'||
        Object.keys(options).some(k=>!['listWindows','signal','timeoutMs'].includes(k)))throw Error('请选择支持的应用。')
    if(platform!=='win32')throw Error('此功能仅支持 Windows。')
    const {listWindows,signal,timeoutMs=20000}=options
    if(!Number.isSafeInteger(timeoutMs)||timeoutMs<=0||timeoutMs>30000)throw Error('等待时间无效。')
    if(signal?.aborted)throw cancelled()
    const controller=new AbortController(),timeout=Symbol('timeout')
    const cancel=()=>controller.abort(cancelled())
    signal?.addEventListener('abort',cancel,{once:true})
    const timer=setTimeout(()=>controller.abort(timeout),timeoutMs)
    const stop=controller.signal
    const current=()=>{
      stop.throwIfAborted()
      if(performance.now()>=deadline){controller.abort(timeout);throw timeout}
    }
    const deadline=performance.now()+timeoutMs
    // A stuck list or launcher must not keep the picker waiting. Any late
    // resolution is discarded and can never trigger a second launch.
    async function bounded(operation,message){
      current()
      let onStop
      const interrupted=new Promise((_,reject)=>{
        onStop=()=>reject(stop.reason)
        stop.addEventListener('abort',onStop,{once:true})
      })
      try{
        const value=await Promise.race([operation(),interrupted])
        current()
        return value
      }catch{current();throw Error(message)}
      finally{stop.removeEventListener('abort',onStop)}
    }
    let rows=[]
    const list=async()=>{
      rows=[] // A new enumeration can revoke all IDs from the preceding one.
      rows=await bounded(async()=>snapshot(await listWindows(stop)),'未能获取窗口列表，请刷新后重试。')
      return rows.filter(r=>matches(app,r))
    }
    const result=({status,ids})=>({status,ids,rows:rows.filter(r=>!r.id.startsWith('waiting:')).map(({windowKey,...row})=>row)})
    try{
      const file=await bounded(()=>installedPath(app,env,files),'无法检查应用安装位置。')
      if(!file)throw Error('未找到 '+app.name+' 的可信系统安装。')
      const before=await list()
      await bounded(()=>spawn(file,app.browser?['--new-window','about:blank']:[]),'无法启动 '+app.name+'，请检查应用是否可用。')
      let held=0
      for(;;){
        await bounded(()=>pause(400,undefined,{signal:stop}),'等待窗口失败。')
        const found=difference(before,await list())
        if(found?.ids.some(key=>key.startsWith('waiting:'))){
          if(++held>=5)return result({status:'blocked',ids:[]})
          continue
        }
        held=0
        if(found)return result(found)
      }
    }catch(error){
      if(error===timeout)return result({status:'timeout',ids:[]})
      throw error
    }finally{
      clearTimeout(timer)
      signal?.removeEventListener('abort',cancel)
    }
  }
}
export const launchDesktopApp=createDesktopLauncher()
