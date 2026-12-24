// Windows ML, CPU only. This optional verifier receives a short anonymous
// feature matrix, never a model prompt, microphone handle or audio path.
import {spawn} from 'node:child_process'
import path from 'node:path'
import {fbank,readTokens} from './voice-features.mjs'

const script=String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Linq;
public static class WordCheck {
  public static string Collapse(object source){
    var data=((IEnumerable<float>)source).ToArray();
    int last=0;
    double worst=0,sum=0;
    var ids=new List<int>();
    if(data.Length%1000!=0||data.Length>300000)throw new InvalidOperationException();
    for(int start=0;start<data.Length;start+=1000){
      int id=0;
      for(int j=1;j<1000;j++)if(data[start+j]>data[start+id])id=j;
      if(id!=0&&id!=last){
        double log=data[start+id];
        if(Double.IsNaN(log)||Double.IsInfinity(log)||log>0.01)throw new InvalidOperationException();
        worst=Math.Min(log,worst);sum+=log;
        ids.Add(id);
      }
      last=id;
    }
    Array.Clear(data,0,data.Length);
    if(ids.Count==0)return "-";
    string pending=(worst<Math.Log(0.55) || sum/ids.Count<Math.Log(0.85))?"?":"";
    return pending+String.Join(",",ids);
  }
}
'@
$m=[Windows.AI.MachineLearning.LearningModel,Windows.AI.MachineLearning,ContentType=WindowsRuntime]::LoadFromFilePath($env:TC_FILE)
$cpu=[Windows.AI.MachineLearning.LearningModelDevice,Windows.AI.MachineLearning,ContentType=WindowsRuntime]::new(1)
$opt=[Windows.AI.MachineLearning.LearningModelSessionOptions,Windows.AI.MachineLearning,ContentType=WindowsRuntime]::new()
$opt.BatchSizeOverride=1
$opt.CloseModelOnSessionCreation=$true
$session=[Windows.AI.MachineLearning.LearningModelSession,Windows.AI.MachineLearning,ContentType=WindowsRuntime]::new($m,$cpu,$opt)
$read=[IO.BinaryReader]::new([Console]::OpenStandardInput())
[Console]::WriteLine('READY')
try{
  while($true){
    [int]$frames=$read.ReadInt32()
    if($frames -eq 0){break}
    if($frames -lt 25 -or $frames -gt 950){throw 'shape'}
    [byte[]]$bytes=$read.ReadBytes(320*$frames)
    if($bytes.Length -ne 320*$frames){throw 'input'}
    [float[]]$f=[float[]]::new(80*$frames)
    [Buffer]::BlockCopy($bytes,0,$f,0,$bytes.Length)
    $x=[Windows.AI.MachineLearning.TensorFloat,Windows.AI.MachineLearning,ContentType=WindowsRuntime]::CreateFromArray([long[]]@(1,$frames,80),$f)
    $length=[Windows.AI.MachineLearning.TensorInt64Bit,Windows.AI.MachineLearning,ContentType=WindowsRuntime]::CreateFromArray([long[]]@(1),[long[]]@($frames))
    $b=[Windows.AI.MachineLearning.LearningModelBinding,Windows.AI.MachineLearning,ContentType=WindowsRuntime]::new($session)
    $b.Bind('x',$x)
    $b.Bind('x_lens',$length)
    $r=$session.Evaluate($b,'')
    $codes=$null
    foreach($p in $r.Outputs){
      if($p.Key -eq 'log_probs'){$codes=[WordCheck]::Collapse($p.Value.GetAsVectorView())}
    }
    if(!$codes){throw 'output'}
    $b.Clear()
    [Array]::Clear($bytes,0,$bytes.Length)
    [Array]::Clear($f,0,$f.Length)
    [Console]::WriteLine($codes)
    $p=$r=$b=$f=$bytes=$x=$codes=$null
  }
}finally{$session.Dispose();$m.Dispose()}
`
const failure=()=>Error('本机中文复核不可用，仍可使用基础通话。')
export function startVerifier({model,tokens},signal,onError){
  signal.throwIfAborted()
  const root=process.env.SystemRoot,cwd=path.join(root,'System32'),ps=path.join(cwd,'WindowsPowerShell','v1.0')
  const decode=readTokens(tokens)
  const child=spawn(path.join(ps,'powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {windowsHide:true,cwd,env:{TC_FILE:model,SystemRoot:root,windir:root,Path:cwd,PSModulePath:path.join(ps,'Modules')}})
  let pending,started=false,stopped=false,data='',resolveStart,rejectStart
  const ready=new Promise((ok,no)=>{resolveStart=ok;rejectStart=no})
  const timer=setTimeout(fail,60000)
  function fail(){
    if(stopped)return
    stopped=true
    signal.removeEventListener('abort',fail)
    clearTimeout(timer)
    child.stdin.destroy()
    if(child.exitCode==null)child.kill()
    rejectStart(failure())
    pending?.('')
    data=''
    if(!signal.aborted)onError?.()
  }
  signal.addEventListener('abort',fail,{once:true})
  child.stdin.on('error',fail)
  child.stderr.resume()
  child.on('error',fail);child.once('close',fail)
  child.stdout.on('error',fail)
  child.stdout.setEncoding('ascii').on('data',chunk=>{
    if(stopped)return
    data+=chunk
    if(data.length>4096)return fail()
    const lines=data.split(/\r?\n/)
    data=lines.pop()
    for(const row of lines){
      if(!started&&row==='READY'){
        clearTimeout(timer);started=true;resolveStart()
      }else if(!pending||!/^(-|\??\d{1,3}(,\d{1,3}){0,299})$/.test(row))return fail()
      else if(row==='-')pending('')
      else if(row.startsWith('?'))pending({tentative:decode(row.slice(1).split(',').map(Number))})
      else pending(decode(row.split(',').map(Number)))
    }
  })
  return {
    ready,
    async read(pcm){
      if(!started||stopped||pending)return ''
      const matrix=fbank(pcm)
      const data=Buffer.alloc(4+matrix.byteLength)
      data.writeUInt32LE(matrix.length/80)
      Buffer.from(matrix.buffer).copy(data,4)
      matrix.fill(0)
      return new Promise(resolve=>{
        const timeout=setTimeout(fail,5000)
        pending=caption=>{pending=null;clearTimeout(timeout);resolve(caption)}
        try{child.stdin.write(data,()=>data.fill(0))}
        catch{data.fill(0);fail()}
      })
    }
  }
}
