import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import os from 'node:os'
import path from 'node:path'
import {audioSource} from './app-sound.win.mjs'
import {hasSecret} from './providers.mjs'

const unavailable='本机无法隔离这个应用的播放声。已停止，未切换到系统声音。'
export function startAppMeter(){
  if(process.platform!=='win32'||Number(os.release().split('.')[2])<20348)throw Error(unavailable)
  const script=[
    "$ErrorActionPreference='Stop'",
    "[Console]::InputEncoding=[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)",
    "$src=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine()))",
    "try { Add-Type -AssemblyName System.Speech; $asr=[System.Speech.Recognition.SpeechRecognitionEngine].Assembly.Location } catch { $asr=$null }",
    'if($asr){ Add-Type -TypeDefinition ("#define CAPTION`n"+$src) -ReferencedAssemblies System.Web.Extensions,$asr } else { Add-Type -TypeDefinition $src -ReferencedAssemblies System.Web.Extensions }',
    "[AppSound]::Run("+process.pid+")"
  ].join('\n')
  const child=spawn(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-MTA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {windowsHide:true,stdio:['pipe','pipe','ignore']})
  let phase='listing',sources=[],source,level=0,received=0,timer,heartbeat,resolve,reject
  let caption
  function alive(){
    clearTimeout(heartbeat)
    heartbeat=setTimeout(stop,4000)
  }
  function stop(){
    if(phase==='closed')return
    phase='closed';level=0;source=null;sources=[]
    caption?.reject(Error(unavailable));caption=null
    clearTimeout(timer);clearTimeout(heartbeat)
    child.stdin.destroy()
    if(child.exitCode==null)child.kill()
    reject?.(Error(unavailable));resolve=reject=null
  }
  function wait(ms){
    clearTimeout(timer)
    timer=setTimeout(stop,ms)
    return new Promise((ok,no)=>{resolve=ok;reject=no})
  }
  function done(value){
    clearTimeout(timer);resolve(value);resolve=reject=null
  }
  const list=wait(12000)
  child.on('error',stop);child.stdin.on('error',stop);child.stdout.on('error',stop);child.on('exit',stop)
  createInterface({input:child.stdout}).on('line',line=>{
    if(phase==='closed')return
    try{
      if(phase==='listing'){
        const rows=JSON.parse(line)
        if(!Array.isArray(rows))return stop()
        sources=rows.filter(r=>/^[a-f0-9-]{36}$/.test(r.id)&&Number.isInteger(r.pid)&&r.pid!==process.pid&&
          typeof r.app==='string'&&r.app.length<=90&&!hasSecret(r.app))
        phase='picker';done(sources)
        timer=setTimeout(stop,60000)
      }else if(phase==='starting'&&line==='live'){
        phase='live';received=Date.now();done(true);alive()
        timer=setTimeout(stop,300000)
      }else if(phase==='live'&&caption&&line.startsWith('caption ')&&line.length<4096){
        const text=JSON.parse(line.slice(8))
        if(typeof text!=='string'||text.length>600)return stop()
        caption.resolve(hasSecret(text)||/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(text)?'':text.trim())
        caption=null
      }else if(phase==='live'&&/^(?:[0-9]|10)$/.test(line)){
        level=Number(line);received=Date.now()
      }else stop()
    }catch{stop()}
  })
  child.stdin.write(Buffer.from(audioSource).toString('base64')+'\n')
  return {list,stop,
    caption(id,lang){
      const locale=({zh:'zh-CN',en:'en-US',de:'de-DE',fr:'fr-FR',es:'es-ES',ja:'ja-JP'})[lang]||lang
      if(phase!=='live'||source?.id!==id||caption||!['zh-CN','en-US','de-DE','fr-FR','es-ES','ja-JP'].includes(locale))throw Error(unavailable)
      const result=new Promise((resolve,reject)=>caption={resolve,reject})
      child.stdin.write('caption '+locale+'\n')
      return result
    },
    select(id){
      if(phase!=='picker'||!(source=sources.find(r=>r.id===id))){stop();throw Error(unavailable)}
      phase='starting'
      const ready=wait(8500)
      child.stdin.write(source.id+'\n')
      return ready
    },
    read(){
      if(phase!=='live'||Date.now()-received>1800){stop();throw Error(unavailable)}
      alive()
      return {id:source.id,level}
    }
  }
}
