// Only materialize the current local discussion reply. SpeechSynthesizer.Speak
// accepts plain text, never SSML, markup, a file path, or a device command.
import {spawn} from 'node:child_process'
import path from 'node:path'
import {speechEnds} from './voice-playback.mjs'

const unavailable='本机没有可用的离线朗读参考，请关闭插话后使用按住说。'
const maxFrames=16000*65
const script=String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$chunks=([IO.StreamReader]::new([Console]::OpenStandardInput(),[Text.Encoding]::UTF8)).ReadToEnd() | ConvertFrom-Json
$fmt=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
$voice=[System.Speech.Synthesis.SpeechSynthesizer]::new()
$bytes=[IO.MemoryStream]::new()
try{
  $v=$voice.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq $env:TC_LOCALE -and $_.VoiceInfo.Name.StartsWith('Microsoft') } | Select-Object -First 1
  if(!$v){throw 'voice unavailable'}
  $voice.SelectVoice($v.VoiceInfo.Name)
  $voice.SetOutputToAudioStream($bytes,$fmt)
  $out=[IO.BinaryWriter]::new([Console]::OpenStandardOutput())
  foreach($phrase in $chunks){
    $voice.Speak([string]$phrase)
    if($bytes.Length -gt 2080000){throw 'too long'}
    $out.Write([int]$bytes.Length)
  }
  $voice.SetOutputToNull()
  $bytes.WriteTo($out.BaseStream)
  $out.Flush()
}finally{
  $voice.Dispose()
  $bytes.Dispose()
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
export async function localSpeech(text,language,signal){
  signal.throwIfAborted()
  const locale=({'zh-CN':'zh-CN',zh:'zh-CN',en:'en-US','en-US':'en-US',de:'de-DE',fr:'fr-FR',ja:'ja-JP',es:'es-ES'})[language]
  if(process.platform!=='win32'||typeof locale!=='string'||!text?.trim()||text.length>1400)throw Error(unavailable)
  const ends=speechEnds(text)
  if(!ends.length||ends.length>64)throw Error(unavailable)
  const payload=Buffer.from(JSON.stringify(ends.map((end,i)=>text.slice(ends[i-1]||0,end))))
  const root=process.env.SystemRoot,cwd=path.join(root,'System32')
  const home=path.join(cwd,'WindowsPowerShell','v1.0')
  try{
    return await new Promise((resolve,reject)=>{
      const child=spawn(path.join(home,'powershell.exe'),['-NoProfile','-NoLogo','-NonInteractive','-Command',script],
        {cwd,windowsHide:true,env:{SystemRoot:root,windir:root,Path:cwd,PSModulePath:path.join(home,'Modules'),TC_LOCALE:locale}})
      let done=false,length=0
      const chunks=[]
      const fail=()=>finish(signal.reason||Error(unavailable))
      const timer=setTimeout(fail,14000)
      function finish(error){
        if(done)return
        done=true
        clearTimeout(timer)
        signal.removeEventListener('abort',fail)
        if(error){
          if(child.exitCode===null)child.kill()
          reject(error)
        }else{
          const data=Buffer.concat(chunks)
          try{resolve(decode(data,ends))}catch{reject(Error(unavailable))}
          finally{data.fill(0)}
        }
        for(const chunk of chunks)chunk.fill(0)
        chunks.length=0
      }
      child.on('error',fail);child.stdin.on('error',fail);child.stdout.on('error',fail)
      child.stderr.resume()
      child.stdout.on('data',b=>{
        if(done){b.fill(0);return}
        chunks.push(b)
        if((length+=b.length)>maxFrames*2+ends.length*4)fail()
      })
      child.once('close',code=>code===0?finish():fail())
      signal.addEventListener('abort',fail,{once:true})
      child.stdin.end(payload)
    })
  }finally{payload.fill(0)}
}
