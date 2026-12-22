// Windows desktop speech recognition, from a finite PCM buffer. The helper
// has no microphone, takes no user-supplied program text, and opens no paths.
import {spawn} from 'node:child_process'
import path from 'node:path'

export const maxVoiceMs=15000
const unavailable='本机听写不可用，请改用文字。'
const script=String.raw`$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$language=[Environment]::GetEnvironmentVariable('TC_LOCALE')
$engine=[System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -eq $language -and $_.Id -match '^MS-[0-9]+-[0-9]+-DESK$' } | Select-Object -First 1
if(!$engine){exit 3}
$rec=[System.Speech.Recognition.SpeechRecognitionEngine]::new($engine)
$pcm=[IO.MemoryStream]::new()
try {
  $rec.UpdateRecognizerSetting('AdaptationOn',0)
  $rec.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
  if($env:TC_CUE -eq '1' -and $language -eq 'zh-CN'){
    # Keep open dictation and include backchannels as equally valid alternatives.
    # A narrow stop-only grammar tends to coerce unrelated sounds into stops.
    $phrases=[string[]]@('停一下','请停一下','等一下','不对','暂停','等一等','不是','先停一下','先停','先别说','不要继续','好的','知道了','嗯','好','是的','对','行','继续')
    $builder=[System.Speech.Recognition.GrammarBuilder]::new()
    $builder.Culture=$engine.Culture
    $builder.Append([System.Speech.Recognition.Choices]::new($phrases))
    $rec.LoadGrammar([System.Speech.Recognition.Grammar]::new($builder))
  }
  [Console]::OpenStandardInput().CopyTo($pcm)
  if($pcm.Length -lt 3200 -or $pcm.Length -gt 480000){exit 4}
  $pcm.Position=0
  $format=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
  $rec.SetInputToAudioStream($pcm,$format)
  $lines=@()
  Register-ObjectEvent -InputObject $rec -EventName SpeechRecognized -SourceIdentifier tc-word
  Register-ObjectEvent -InputObject $rec -EventName SpeechRecognitionRejected -SourceIdentifier tc-unknown
  Register-ObjectEvent -InputObject $rec -EventName RecognizeCompleted -SourceIdentifier tc-finished
  $rec.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
  $done=Wait-Event -SourceIdentifier tc-finished -Timeout 7
  if(!$done -or $done.SourceEventArgs.Error -or $done.SourceEventArgs.Cancelled){exit 5}
  $uncertain=(Get-Event -SourceIdentifier tc-unknown -ErrorAction SilentlyContinue)
  foreach($event in (Get-Event -SourceIdentifier tc-word -ErrorAction SilentlyContinue)){
    $r=$event.SourceEventArgs.Result
    $score=if($uncertain){0}else{$r.Confidence}
    $lines+=@{text=$r.Text;score=$score}
  }
  $json=ConvertTo-Json -Compress -InputObject $lines
  [Console]::WriteLine($json)
} finally {
  $rec.Dispose()
  $pcm.Dispose()
}`
export function pcmBytes(wav){
  if(!(wav instanceof Uint8Array)||wav.length<3244||wav.length>480044||(wav.length%2))throw Error(unavailable)
  const b=Buffer.from(wav.buffer,wav.byteOffset,wav.byteLength)
  if(b.toString('ascii',0,4)!=='RIFF'||b.readUInt32LE(4)!==b.length-8
    ||b.toString('ascii',8,16)!=='WAVEfmt '||b.readUInt32LE(16)!==16||b.readUInt16LE(20)!==1
    ||b.readUInt16LE(22)!==1||b.readUInt32LE(24)!==16000||b.readUInt32LE(28)!==32000||b.readUInt16LE(32)!==2
    ||b.readUInt16LE(34)!==16||b.toString('ascii',36,40)!=='data'||b.readUInt32LE(40)!==b.length-44)throw Error(unavailable)
  return b.subarray(44)
}
export function recognition(raw){
  let rows
  try{rows=JSON.parse(raw)}catch{throw Error(unavailable)}
  if(!Array.isArray(rows)||!rows.length||rows.length>=20||rows.some(r=>
    !r || typeof r.text!=='string' || !r.text.trim() || r.text.length>600 ||
    /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(r.text) ||
    !Number.isFinite(r.score) || r.score<0 || r.score>1))throw Error(unavailable)
  const text=rows.map(r=>r.text.trim()).join(' ')
  if(text.length>600)throw Error(unavailable)
  return {text,uncertain:rows.some(r=>r.score<0.8)}
}
export async function localTranscript(wav,language,signal,interjection=false){
  signal.throwIfAborted()
  const pcm=pcmBytes(wav)
  return recognizer(language,signal,interjection)(pcm)
}

// Only for an already authorized listening turn. Priming the local engine
// overlaps its startup with playback, without sending it ambient frames.
export function prepareCorrection(language,signal){
  const consume=recognizer(language,signal,true)
  return wav=>consume(pcmBytes(wav))
}

function recognizer(language,signal,interjection){
  signal.throwIfAborted()
  if(process.platform!=='win32')throw Error(unavailable)
  const locale=({'zh-CN':'zh-CN',zh:'zh-CN',en:'en-US','en-US':'en-US',de:'de-DE',fr:'fr-FR',ja:'ja-JP',es:'es-ES'})[language]
  if(typeof locale!=='string')throw Error(unavailable)
  const system=process.env.SystemRoot,cwd=path.join(system,'System32')
  const home=path.join(cwd,'WindowsPowerShell','v1.0')
  let write
  const result=new Promise((resolve,reject)=>{
    const child=spawn(path.join(home,'powershell.exe'),['-NoProfile','-NoLogo','-NonInteractive','-Command',script],
      {windowsHide:true,cwd,env:{SystemRoot:system,windir:system,Path:cwd,PSModulePath:path.join(home,'Modules'),TC_LOCALE:locale,TC_CUE:interjection===true?'1':'0'}})
    let ended=false,raw=''
    const abort=()=>finish(signal.reason||Error(unavailable))
    function finish(error){
      if(ended)return
      ended=true
      clearTimeout(timer)
      signal.removeEventListener('abort',abort)
      if(error){
        if(child.exitCode===null)child.kill()
        reject(error)
      } else {
        try{resolve(recognition(raw))}catch{reject(Error(unavailable))}
      }
      raw=''
    }
    const fail=()=>finish(Error(unavailable))
    let timer=setTimeout(fail,18000)
    signal.addEventListener('abort',abort,{once:true})
    child.stdout.setEncoding('utf8')
    child.stdout.on('data',b=>{raw+=b;if(raw.length>8192)fail()})
    child.stderr.resume()
    child.on('error',fail)
    child.stdin.on('error',fail)
    child.on('close',code=>code===0?finish():fail())
    write=pcm=>{
      if(ended)return
      clearTimeout(timer)
      timer=setTimeout(fail,12000)
      child.stdin.end(pcm)
    }
  })
  // The user can mute, hang up, or change device without ever speaking.
  result.catch(()=>{})
  let used=false
  return async pcm=>{
    signal.throwIfAborted()
    if(used)throw Error(unavailable)
    used=true
    write?.(pcm)
    return result
  }
}
