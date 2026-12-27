// Only materialize the current local discussion reply. SpeechSynthesizer.Speak
// accepts plain text, never SSML, markup, a file path, or a device command.
import {spawn} from 'node:child_process'
import path from 'node:path'
import {speechEnds} from './voice-playback.mjs'

const unavailable='本机没有可用的离线朗读参考，请关闭插话后使用按住说。'
export const maxFrames=16000*65
const script=String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$inputLines=[IO.StreamReader]::new([Console]::OpenStandardInput(),[Text.Encoding]::UTF8)
$fmt=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
$voice=[System.Speech.Synthesis.SpeechSynthesizer]::new()
try{
  $v=$voice.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq $env:TC_LOCALE -and $_.VoiceInfo.Name.StartsWith('Microsoft') } | Select-Object -First 1
  if(!$v){throw 'voice unavailable'}
  $voice.SelectVoice($v.VoiceInfo.Name)
  $voice.Rate=[int]$env:TC_SPEECH_RATE
  $out=[IO.BinaryWriter]::new([Console]::OpenStandardOutput())
  while($null -ne ($line=$inputLines.ReadLine())){
    $chunks=$line | ConvertFrom-Json
    $bytes=[IO.MemoryStream]::new()
    try{
      $voice.SetOutputToAudioStream($bytes,$fmt)
      foreach($phrase in $chunks){
        $voice.Speak([string]$phrase)
        if($bytes.Length -gt 2080000){throw 'too long'}
        $out.Write([int]$bytes.Length)
      }
      $voice.SetOutputToNull()
      $bytes.WriteTo($out.BaseStream)
      $out.Flush()
    }finally{
      [Array]::Clear($bytes.GetBuffer(),0,[int]$bytes.Length)
      $bytes.Dispose()
      $phrase=$chunks=$line=$null
    }
  }
}finally{
  $voice.Dispose()
  $inputLines.Dispose()
}`

function decode(data,ends){
  const header=ends.length*4
  if(data.length<=header||data.length>maxFrames*2+header)throw Error(unavailable)
  let previous=0
  const segments=ends.map((end,i)=>{
    const bytes=data.readUInt32LE(i*4)
    if(bytes%2||bytes<=previous||bytes+header>data.length)throw Error(unavailable)
    previous=bytes
    return {end,until:bytes/2}
  })
  if(previous+header!==data.length)throw Error(unavailable)
  return {segments,pcm:new Uint8Array(data.subarray(header))}
}
// Reuse a serial, in-memory renderer only within one explicit call.
// Discard the worker with a cancelled job, so partial PCM can never be
// mistaken for the next answer.
export function localNarrator(language,rate=0){
  if(!Number.isInteger(rate)||rate<0||rate>3)throw Error(unavailable)
  const locale=({'zh-CN':'zh-CN',zh:'zh-CN',en:'en-US','en-US':'en-US',de:'de-DE',fr:'fr-FR',ja:'ja-JP',es:'es-ES'})[language]
  if(process.platform!=='win32'||typeof locale!=='string')throw Error(unavailable)
  const root=process.env.SystemRoot,cwd=path.join(root,'System32')
  const home=path.join(cwd,'WindowsPowerShell','v1.0')
  let worker,idle,closed=false
  function discard(handle,reason){
    if(!handle||handle!==worker)return
    worker=null
    clearTimeout(idle)
    const {child,job}=handle
    child.stdin.destroy()
    if(child.exitCode===null)child.kill()
    job?.finish(reason||Error(unavailable))
  }
  function rest(handle){
    clearTimeout(idle)
    idle=setTimeout(()=>discard(handle),45000)
    idle.unref?.()
  }
  function warm(){
    if(closed)throw Error(unavailable)
    if(worker)return worker
    const child=spawn(path.join(home,'powershell.exe'),['-NoProfile','-NoLogo','-NonInteractive','-Command',script],
      {cwd,windowsHide:true,env:{SystemRoot:root,windir:root,Path:cwd,PSModulePath:path.join(home,'Modules'),TC_LOCALE:locale,TC_SPEECH_RATE:String(rate)}})
    const handle=worker={child}
    const fail=()=>discard(handle)
    child.on('error',fail);child.stdin.on('error',fail);child.stdout.on('error',fail)
    child.once('close',fail)
    child.stderr.resume()
    child.stdout.on('data',b=>{
      try{
        const job=handle.job
        if(!job||handle!==worker||job.used+b.length>job.data.length)return fail()
        b.copy(job.data,job.used);job.used+=b.length
        if(job.used<job.header)return
        const size=job.header+job.data.readUInt32LE(job.header-4)
        if(size>job.data.length||size<job.used)return fail()
        if(size===job.used)job.finish()
      }finally{b.fill(0)}
    })
    rest(handle)
    return handle
  }
  async function render(text,signal){
    signal.throwIfAborted()
    if(typeof text!=='string'||!text.trim()||text.length>1400||worker?.job)throw Error(unavailable)
    const ends=speechEnds(text)
    if(!ends.length||ends.length>64)throw Error(unavailable)
    const handle=warm()
    clearTimeout(idle)
    const header=ends.length*4,data=Buffer.alloc(header+maxFrames*2)
    const payload=Buffer.from(JSON.stringify(ends.map((end,i)=>text.slice(ends[i-1]||0,end)))+'\n')
    return new Promise((resolve,reject)=>{
      const abort=()=>discard(handle,signal.reason)
      const timer=setTimeout(abort,14000)
      const job=handle.job={header,data,used:0,finish(error){
        if(handle.job!==job)return
        handle.job=null
        clearTimeout(timer)
        signal.removeEventListener('abort',abort)
        try{
          if(error)reject(error)
          else{
            resolve(decode(data.subarray(0,job.used),ends))
            rest(handle)
          }
        }catch{discard(handle);reject(Error(unavailable))}
        finally{data.fill(0)}
      }}
      signal.addEventListener('abort',abort,{once:true})
      try{handle.child.stdin.write(payload,()=>payload.fill(0))}
      catch{payload.fill(0);discard(handle)}
    })
  }
  return {warm,render,close(){closed=true;discard(worker)}}
}

export async function localSpeech(text,language,signal){
  signal.throwIfAborted()
  const speaker=localNarrator(language)
  try{return await speaker.render(text,signal)}
  finally{speaker.close()}
}
