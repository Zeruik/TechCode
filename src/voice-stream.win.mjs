// Local, opt-in Windows dictation. PCM only travels over stdin. No default
// sound device, files, profile adaptation, shell arguments or network client.
import {spawn} from 'node:child_process'
import path from 'node:path'
import {voiceIntent} from './live-captions.mjs'
import {CallEnvelope} from './voice-bursts.mjs'
const script=String.raw`$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
Add-Type -ReferencedAssemblies System.Speech -TypeDefinition @'
using System;
using System.IO;
using System.Speech.AudioFormat;
using System.Speech.Recognition;
using System.Text;
using System.Threading;

// System.Speech queries the stream position even for live input. Accept
// position probes, never retain old audio or seek to another input.
public sealed class MicPipe : Stream {
  readonly Stream pipe=Console.OpenStandardInput();
  long offset;
  public override bool CanRead {get{return true;}}
  public override bool CanSeek {get{return true;}}
  public override bool CanWrite {get{return false;}}
  public override long Position {get{return offset;} set{Seek(value,SeekOrigin.Begin);}}
  public override long Length {get{return Int32.MaxValue;}}
  public override long Seek(long value,SeekOrigin mode){
    if((mode==SeekOrigin.Current&&value==0)||(mode==SeekOrigin.Begin&&value==offset))return offset;
    throw new NotSupportedException();
  }
  public override int Read(byte[] bytes,int start,int count){
    int got=0;
    // A short read is interpreted by SAPI as EOF, including a pipe packet
    // boundary in the middle of a sentence.
    while(got<count){
      int n=pipe.Read(bytes,start+got,count-got);
      if(n==0)break;
      got+=n;
    }
    offset+=got;return got;
  }
  public override void SetLength(long n){throw new NotSupportedException();}
  public override void Write(byte[] bytes,int start,int n){throw new NotSupportedException();}
  public override void Flush(){}
  protected override void Dispose(bool closing){if(closing)pipe.Dispose();base.Dispose(closing);}
}

public sealed class DictateLocal {
  static readonly object gate=new object();
  static void send(string kind,string text) {
    if(String.IsNullOrWhiteSpace(text))return;
    lock(gate)Console.WriteLine(kind+Convert.ToBase64String(Encoding.UTF8.GetBytes(text)));
  }
  public static void Run(){
    RecognizerInfo engine=null;
    foreach(var r in SpeechRecognitionEngine.InstalledRecognizers()){
      if(r.Culture.Name==Environment.GetEnvironmentVariable("TC_LOCALE")&&r.Id.StartsWith("MS-")&&r.Id.EndsWith("-DESK")){engine=r;break;}
    }
    if(engine==null)throw new InvalidOperationException();
    using(var rec=new SpeechRecognitionEngine(engine))
    using(var done=new ManualResetEvent(false))
    using(var input=new MicPipe()){
      rec.UpdateRecognizerSetting("AdaptationOn",0);
      rec.LoadGrammar(new DictationGrammar());
      // Keep open dictation. A small supplemental grammar lets the installed
      // recognizer resolve ordinals in short document references. Never
      // rewrite an already recognized sentence or act on any transcription.
      if(engine.Culture.Name=="zh-CN"){
        try{
          var line=new GrammarBuilder();
          line.Culture=engine.Culture;
          line.Append(new GrammarBuilder(new Choices("请","请帮我","帮我","麻烦","麻烦你")),0,1);
          line.Append(new GrammarBuilder(new Choices("这是","现在是","打开","找到","看一下","看看","翻到","跳到","切换到","回到","读一下","朗读","修改","检查","转到","查看","看","读")),0,1);
          line.Append("第");
          var digits=new Choices();
          string chars="零一二三四五六七八九";
          for(int n=1;n<=99;n++){
            string word=n>=10?(n>=20?chars.Substring(n/10,1):"")+"十":"";
            digits.Add(word+(n%10==0?"":chars.Substring(n%10,1)));
          }
          line.Append(digits);
          line.Append(new Choices("页","章","句","句话","个字","个词","段","段话","行","列","节","项","个表格","张表","张图片","张幻灯片","个段落","个窗口","块屏幕","个按钮","部分"));
          var shortcut=new Grammar(line);
          shortcut.Weight=0.7f;
          rec.LoadGrammar(shortcut);
        }catch(ArgumentException){}catch(InvalidOperationException){}catch(NotSupportedException){}
      }
      if(Environment.GetEnvironmentVariable("TC_CALL")=="1"&&(engine.Culture.Name=="zh-CN"||engine.Culture.Name=="en-US")){
        try{
          var pause=new GrammarBuilder();
          pause.Culture=engine.Culture;
          pause.Append(engine.Culture.Name=="zh-CN"?
            new Choices("先别说","别说了","等一下","请等一下","先停一下","停止朗读","暂停","打住","先别说了","停一下"):
            new Choices("stop","pause","please stop","hold on","stop talking","please wait"));
          rec.LoadGrammar(new Grammar(pause));
          // Brief listener acknowledgements can sound like unrelated
          // homophones in unrestricted dictation. Keep these call-only.
          var listener=new GrammarBuilder();
          listener.Culture=engine.Culture;
          listener.Append(engine.Culture.Name=="zh-CN"?
            new Choices("哦","嗯","嗯嗯","嗯哼","对","是啊","好","好的","是的","知道了","我在听","你继续","没错"):
            new Choices("ok","okay","yes","yeah","right","mm-hmm","I see","go on","uh huh"));
          rec.LoadGrammar(new Grammar(listener));
        }catch(ArgumentException){}catch(InvalidOperationException){}catch(NotSupportedException){}
      }
      // A call may finalize a local phrase before the conversational pause.
      // The renderer still waits for silence and the final review before
      // asking. Keep standalone dictation's original punctuation windows.
      bool call=Environment.GetEnvironmentVariable("TC_CALL")=="1";
      rec.EndSilenceTimeout=TimeSpan.FromMilliseconds(call?160:360);
      rec.EndSilenceTimeoutAmbiguous=TimeSpan.FromMilliseconds(call?250:680);
      rec.InitialSilenceTimeout=TimeSpan.Zero;
      rec.BabbleTimeout=TimeSpan.Zero;
      bool okay=false;
      rec.SpeechHypothesized+=(o,e)=>send("H",e.Result.Text);
      bool timed=Environment.GetEnvironmentVariable("TC_TIMED")=="1";
      rec.SpeechRecognized+=(o,e)=>{
        bool certain=e.Result.Confidence>=0.8;
        if(timed){
          var clip=e.Result.Audio;
          if(clip!=null){
            send(certain?"C":"T",clip.AudioPosition.Ticks/625+" "+clip.Duration.Ticks/625+" "+e.Result.Text);
            return;
          }
        }
        send(certain?"F":"U",e.Result.Text);
      };
      rec.SpeechRecognitionRejected+=(o,e)=>send("R","?");
      rec.RecognizeCompleted+=(o,e)=>{okay=e.Error==null&&!e.Cancelled;done.Set();};
      var format=new SpeechAudioFormatInfo(16000,AudioBitsPerSample.Sixteen,AudioChannel.Mono);
      rec.SetInputToAudioStream(input,format);
      rec.RecognizeAsync(RecognizeMode.Multiple);
      Console.WriteLine("READY");
      done.WaitOne();
      if(!okay)throw new InvalidOperationException();
      Console.WriteLine("END");
    }
  }
}
'@
[DictateLocal]::Run()`

const unavailable='无法启动本机连续听写，请在 Windows 检查语音语言包。'
const ended='听写已中断，已确认的文字仍在草稿中。'
const locales=new Map([['zh-CN','zh-CN'],['zh','zh-CN'],['en','en-US'],['en-US','en-US'],['de','de-DE'],['fr','fr-FR'],['ja','ja-JP'],['es','es-ES']])
export function speechEvents(timed=false,conversation=false){
  const envelope=conversation?new CallEnvelope():null
  let draft='',segments=[],missed=false
  return {
    record(pcm){envelope?.record(pcm)},
    push(line){
      if(!/^[HFURTC][A-Za-z0-9+/]{1,16384}={0,2}$/.test(line)||segments.length>=48)throw Error(ended)
      const text=Buffer.from(line.slice(1),'base64').toString('utf8').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,' ').trim()
      if(!text||text.length>4096||text.includes('\ufffd'))throw Error(ended)
      draft=line[0]==='H'?text:''
      if(line[0]==='T'||line[0]==='C'){
        const fields=(timed||conversation)&&/^(\d{1,15}) (\d{1,8}) (.+)$/.exec(text)
        if(!fields)throw Error(ended)
        const start=Number(fields[1]),count=Number(fields[2]),review=line[0]==='T'
        if(review&&envelope?.burst(start,count)&&voiceIntent(fields[3])!=='quiet'){
          // A gap invalidates the pending sentence, including earlier
          // selections. Never join speech on either side into an action.
          missed=true
          return
        }
        segments.push({text:fields[3],review,...(timed?{start,count}:{})})
      }
      if(line[0]==='R')missed=true
      if(line[0]==='F'||line[0]==='U')segments.push({text,review:line[0]==='U'})
    },
    take(){
      const result={draft,segments,missed}
      segments=[];missed=false
      return result
    },
    clear(){draft='';segments=[];missed=false;envelope?.clear()}
  }
}
export function startLocalStream(language,signal,timed=false,conversation=false){
  const locale=locales.get(language)
  if(!locale||process.platform!=='win32')throw Error(unavailable)
  signal.throwIfAborted()
  const root=process.env.SystemRoot,cwd=path.join(root,'System32'),ps=path.join(cwd,'WindowsPowerShell','v1.0')
  const child=spawn(path.join(ps,'powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {windowsHide:true,cwd,env:{TC_LOCALE:locale,TC_CALL:conversation?'1':'0',TC_TIMED:timed||conversation?'1':'0',SystemRoot:root,windir:root,Path:cwd,PSModulePath:path.join(ps,'Modules')}})
  const events=speechEvents(timed,conversation)
  let data='',seen=false,closing=false,stopped=false,gotEnd=false,resolveStart,rejectStart,resolveEnd,rejectEnd,timer
  const ready=new Promise((ok,no)=>{resolveStart=ok;rejectStart=no})
  const done=new Promise((ok,no)=>{resolveEnd=ok;rejectEnd=no})
  done.catch(()=>{})
  function fail(reason){
    if(stopped)return
    stopped=true
    clearTimeout(timer)
    events.clear()
    signal.removeEventListener('abort',fail)
    child.stdin.destroy()
    if(child.exitCode==null)child.kill()
    rejectStart(Error(reason==='startup-timeout'?'本机连续听写启动超时，请稍后重试。':unavailable));rejectEnd(Error(ended))
  }
  timer=setTimeout(fail,12000,'startup-timeout')
  signal.addEventListener('abort',fail,{once:true})
  child.on('error',fail)
  child.stderr.resume()
  child.stdin.on('error',fail)
  child.stdout.setEncoding('ascii').on('data',part=>{
    if(stopped)return
    data+=part
    try{
      if(data.length>131072)throw Error()
      const rows=data.split(/\r?\n/)
      data=rows.pop()
      for(const row of rows){
        if(!seen&&row==='READY'){seen=true;clearTimeout(timer);resolveStart();continue}
        if(!seen||gotEnd)throw Error()
        if(closing&&row==='END'){gotEnd=true;continue}
        events.push(row)
      }
    }catch{fail()}
  })
  child.once('close',code=>{
    if(stopped)return
    if(code||!seen||!closing||!gotEnd||data)return fail()
    stopped=true
    clearTimeout(timer)
    signal.removeEventListener('abort',fail)
    resolveEnd(events.take())
    events.clear()
    events.clear()
  })
  return {
    ready,
    push(pcm){
      if(stopped||!seen||closing||child.stdin.writableLength>64000)throw Error(ended)
      // IPC wipes its own array after return. Keep only the pipe write alive.
      events.record(pcm)
      const copy=Buffer.from(pcm)
      child.stdin.write(copy,()=>copy.fill(0))
      return events.take()
    },
    finish(){
      if(stopped||!seen||closing)throw Error(ended)
      closing=true
      timer=setTimeout(fail,9000)
      child.stdin.end(Buffer.alloc(27200))
      return done
    }
  }
}
