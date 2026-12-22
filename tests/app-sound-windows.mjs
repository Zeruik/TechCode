import {startAppMeter} from '../src/app-sound.mjs'
import {spawn,spawnSync} from 'node:child_process'
import {setTimeout as nap} from 'node:timers/promises'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {once} from 'node:events'
import os from 'node:os'

// Optional Windows integration test. Plays low-level synthetic signals in
// two disposable processes. Never selects an existing user's audio source.
if(process.platform!=='win32'||Number(os.release().split('.')[2])<20348)throw Error('Requires process loopback on Windows')
// --caption also needs local Chinese Windows desktop speech and playback.
const captions=process.argv.includes('--caption')
const src=`
using System;using System.Media;using System.IO;using System.Windows.Forms;using System.Threading.Tasks;
public class QuietProbe : Form {
 protected override bool ShowWithoutActivation{get{return true;}}
 [STAThread]public static void Main(){
 var data=Convert.FromBase64String(Console.ReadLine());
 var bytes=new MemoryStream();var writer=new BinaryWriter(bytes);
 writer.Write(0x46464952);writer.Write(data.Length+36);writer.Write(0x45564157);
 writer.Write(0x20746d66);writer.Write(16);writer.Write(65537);writer.Write(16000);writer.Write(32000);writer.Write(1048578);writer.Write(0x61746164);writer.Write(data.Length);
 writer.Write(data);
 writer.Flush();bytes.Position=0;
 using(var player=new SoundPlayer(bytes))using(var f=new QuietProbe())using(var timer=new Timer{Interval=20}){
 f.Text="TechCode Lab SyntheticTone";f.Width=220;f.Height=100;
 var cmd=Task.Run(()=>Console.ReadLine());
 timer.Tick+=(s,e)=>{if(!cmd.IsCompleted)return;var line=cmd.Result;
 if(line==null){f.Close();return;}if(line=="play")player.PlayLooping();else if(line=="once")player.Play();else player.Stop();cmd=Task.Run(()=>Console.ReadLine());};
 f.Shown+=(s,e)=>{Console.WriteLine("ok");timer.Start();};
 Application.Run(f);
 }}}
`
function samples(){
 if(!captions){
   const tone=Buffer.alloc(32000)
   for(let i=0;i<16000;i++)tone.writeInt16LE(Math.round(220*Math.sin(2*Math.PI*i*19/16000)),i*2)
   return tone
 }
 const code=`$ErrorActionPreference='Stop'
 Add-Type -AssemblyName System.Speech
 $fmt=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
 $s=[System.Speech.Synthesis.SpeechSynthesizer]::new()
 $mem=[IO.MemoryStream]::new()
 try{
   $v=$s.GetInstalledVoices()|Where-Object {$_.VoiceInfo.Culture.Name -eq 'zh-CN' -and $_.VoiceInfo.Name.StartsWith('Microsoft')}|Select-Object -First 1
   if(!$v){throw 'Missing local test voice'}
   $s.SelectVoice($v.VoiceInfo.Name)
   $s.SetOutputToAudioStream($mem,$fmt)
   $s.Speak('今天上海的天气怎么样')
   $s.SetOutputToNull()
   [Console]::WriteLine([Convert]::ToBase64String($mem.ToArray()))
 }finally{$s.Dispose();$mem.Dispose()}`
 const tts=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{windowsHide:true,encoding:'utf8',timeout:12000})
 assert.equal(tts.status,0,'Local speech synthesis unavailable')
 const pcm=Buffer.from(tts.stdout.trim(),'base64')
 for(let i=0;i<pcm.length;i+=2)pcm.writeInt16LE(Math.round(pcm.readInt16LE(i)/14),i)
 return pcm
}
const sample=samples()
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-app-sound-'))
const exe=path.join(dir,'QuietProbe.exe')
let children=[],m
try{
const c=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop'; Add-Type -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine()))) -ReferencedAssemblies System.Windows.Forms,System.Drawing -OutputType ConsoleApplication -OutputAssembly (Join-Path $pwd 'QuietProbe.exe')"],{cwd:dir,windowsHide:true,input:Buffer.from(src).toString("base64")+'\n',encoding:'utf8'})
assert.equal(c.status,0,c.stderr)
async function probe(){
 const child=spawn(path.join(dir,'QuietProbe.exe'),[],{windowsHide:true})
 children.push(child)
 child.stdin.on('error',()=>{})
 child.stdin.write(sample.toString('base64')+'\n')
 const ok=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>null),nap(6000,false,{ref:false})])
 assert.ok(ok,'probe did not start')
 return child
}

 const a=await probe(),b=await probe()
 m=startAppMeter()
 const items=(await m.list).filter(r=>[a.pid,b.pid].includes(r.pid))
 assert.equal(items.length,2)
 console.log('two synthetic programs listed')
 const selected=items.find(r=>r.pid===a.pid).id
 await m.select(selected)
 if(captions){
   const beat=setInterval(()=>{try{m.read()}catch{clearInterval(beat)}},240)
   try{
     for(const source of [a,b]){
       const result=m.caption(selected,'zh-CN')
       assert.throws(()=>m.caption(selected,'zh-CN'))
       await nap(450)
       source.stdin.write('once\n')
       if(source===a)assert.match(await result,/上海/)
       else assert.equal(await result,'')
     }
     const canceled=m.caption(selected,'zh-CN')
     m.stop()
     await assert.rejects(canceled)
     console.log('verified selective local caption, concurrent refusal and cancellation')
   }finally{clearInterval(beat)}
 }else{
 async function measure(){
   await nap(500);let levels=[]
   for(let j=0;j<8;j++){await nap(158);levels.push(m.read().level)}
   console.log(levels.join(','));return Math.max(...levels)
 }
 b.stdin.write('play\n');assert.equal(await measure(),0)
 a.stdin.write('play\n');assert.ok(await measure()>0)
 a.stdin.write('stop\n');assert.equal(await measure(),0)
 a.stdin.end();await nap(550);assert.throws(()=>m.read())
 m.stop()
 m=startAppMeter()
 await m.select((await m.list).find(r=>r.pid===b.pid).id)
 assert.ok(await measure()>0)
 m.stop();assert.throws(()=>m.read())
 console.log('verified same-name source separation, exit, new source and stop')
 }
}finally{
 m?.stop()
 for(const ch of children)ch.stdin.end()
 await nap(350)
 for(const ch of children)if(ch.exitCode==null){const closed=once(ch,'exit');ch.kill();await closed}
 fs.rmSync(exe,{force:true})
 fs.rmdirSync(dir)
}
