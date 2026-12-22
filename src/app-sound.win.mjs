// Process-tree level meter. A second, explicit consent permits a bounded
// local caption. Raw samples never leave this helper.
export const audioSource=String.raw`
using System;
using System.Diagnostics;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

public class AppSound {
  [StructLayout(LayoutKind.Sequential)] struct Variant {
    public long kind;
    public int size;
    public IntPtr data;
  }
  [StructLayout(LayoutKind.Sequential, Pack=2)] public struct Format {
    public ushort codec,channels;
    public uint hz,bytes;
    public ushort block,bits,extra;
  }
  [ComImport,Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface AsyncOp {
    [PreserveSig] int Result(out int status,[MarshalAs(UnmanagedType.IUnknown)] out object client);
  }
  [ComVisible(true),Guid("41D949AB-9862-444A-80F6-C261334DA5EB"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface Callback {
    [PreserveSig] int Complete(AsyncOp op);
  }
  [ComVisible(true),Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface Agile {}
  [ComVisible(true),ClassInterface(ClassInterfaceType.None)]
  public sealed class Ready : Callback, Agile {
    public ManualResetEvent triggered=new ManualResetEvent(false);
    public int hr=-1;
    public object raw;
    public int Complete(AsyncOp op) {
      try { int result=op.Result(out hr,out raw);if(result<0)hr=result; }
      catch {hr=-1;} finally {triggered.Set();}
      return 0;
    }
  }
  [ComImport,Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface Client {
    void Initialize(int mode,uint flags,long duration,long period,ref Format fmt,IntPtr id);
    void BufferSize();
    void Latency();
    void Padding();
    void Supports();
    void Mix();
    void Period();
    void Start();
    void Stop();
    void Reset();
    void SetEvent(IntPtr evt);
    void Service(ref Guid iid,[MarshalAs(UnmanagedType.IUnknown)]out object svc);
  }
  [ComImport,Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface Capture {
    void Buffer(out IntPtr samples,out uint frames,out uint flags,out ulong position,out ulong time);
    void Release(uint frames);
    void Next(out uint count);
  }
  [DllImport("Mmdevapi.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  static extern int ActivateAudioInterfaceAsync(string path,ref Guid iid,ref Variant variant,Callback cb,out AsyncOp op);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int id);

  static Client Open(int pid) {
    IntPtr data=Marshal.AllocCoTaskMem(12);
    try {
      // AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK, PID, INCLUDE_TARGET_PROCESS_TREE.
      Marshal.Copy(new int[]{1,pid,0},0,data,3);
      Variant req=new Variant {kind=65,size=12,data=data};
      var callback=new Ready();
      var iid=typeof(Client).GUID;
      AsyncOp op;
      Marshal.ThrowExceptionForHR(ActivateAudioInterfaceAsync(@"VAD\Process_Loopback",ref iid,ref req,callback,out op));
      if(!callback.triggered.WaitOne(3500))throw new TimeoutException();
      GC.KeepAlive(op);
      Marshal.ThrowExceptionForHR(callback.hr);
      return (Client)callback.raw;
    } finally {Marshal.FreeCoTaskMem(data);}
  }
  class Choice {
    public Process proc; public IntPtr window; public long created;
    public bool Live(){
      int pid;
      return !proc.HasExited&&proc.StartTime.ToFileTimeUtc()==created&&IsWindowVisible(window)&&
        GetWindowThreadProcessId(window,out pid)!=0&&pid==proc.Id;
    }
  }
  sealed class Clip {
    // Match the 16 kHz mono format of the local microphone recognizer.
    readonly byte[] data=new byte[16000*2*5];
    int used,phase,sum,count,peak;
    public void Add(int left,int right){
      if(used==data.Length)return;
      sum+=(left+right)/2;count++;
      phase+=16000;
      if(phase<44100)return;
      phase-=44100;
      int mono=sum/count;
      peak=Math.Max(peak,Math.Abs(mono));
      sum=count=0;
      data[used++]=(byte)mono;data[used++]=(byte)(mono>>8);
    }
    public void Clear(){Array.Clear(data,0,data.Length);}
    public string Caption(string locale){
      try{
#if CAPTION
        if(used<8000||peak<128)return "";
        int gain=Math.Min(16,24000/peak);
        if(gain>1)for(int i=0;i<used;i+=2){
          int n=BitConverter.ToInt16(data,i)*gain;
          data[i]=(byte)n;data[i+1]=(byte)(n>>8);
        }
        foreach(var info in System.Speech.Recognition.SpeechRecognitionEngine.InstalledRecognizers()){
          if(info.Culture.Name!=locale||!System.Text.RegularExpressions.Regex.IsMatch(info.Id,@"^MS-[0-9]+-[0-9]+-DESK$"))continue;
          using(var rec=new System.Speech.Recognition.SpeechRecognitionEngine(info))
          using(var stream=new System.IO.MemoryStream(data,0,used,false)){
            rec.UpdateRecognizerSetting("AdaptationOn",0);
            rec.LoadGrammar(new System.Speech.Recognition.DictationGrammar());
            rec.SetInputToAudioStream(stream,new System.Speech.AudioFormat.SpeechAudioFormatInfo(
              16000,System.Speech.AudioFormat.AudioBitsPerSample.Sixteen,System.Speech.AudioFormat.AudioChannel.Mono));
            var words=new List<string>();
            for(int i=0;i<8;i++){
              var result=rec.Recognize(TimeSpan.FromSeconds(5));
              if(result==null)break;
              if(result.Confidence<0.5)return "";
              words.Add(result.Text);
            }
            var text=String.Join(" ",words.ToArray());
            return text.Length<=600?text:"";
          }
        }
#endif
      }catch{}finally{Clear();}
      return "";
    }
  }
  static void Meter(Choice choice) {
    if(!choice.Live())return;
    var client=Open(choice.proc.Id);
    var fmt=new Format{codec=1,channels=2,hz=44100,bytes=176400,block=4,bits=16};
    using(var evt=new AutoResetEvent(false)){
      client.Initialize(0,0x60000,200000,0,ref fmt,IntPtr.Zero);
      var iid=typeof(Capture).GUID;
      object raw;client.Service(ref iid,out raw);
      var capture=(Capture)raw;
      client.SetEvent(evt.SafeWaitHandle.DangerousGetHandle());
      if(!choice.Live())return;
      var stop=Task.Run(()=>Console.ReadLine());
      Clip clip=null;
      Task<string> decoding=null;
      string locale=null;
      long started=0;
      client.Start();
      try {
        Console.WriteLine("live");
        var clock=Stopwatch.StartNew();
        long last=0; int peak=0;
        while(clock.ElapsedMilliseconds<300000&&choice.Live()){
          if(stop.IsCompleted){
            var line=stop.Result;
            if(line==null||clip!=null||decoding!=null||
               !System.Text.RegularExpressions.Regex.IsMatch(line,@"^caption (zh-CN|en-US|de-DE|fr-FR|es-ES|ja-JP)$"))break;
            locale=line.Substring(8);
            stop=Task.Run(()=>Console.ReadLine());
            // Discard any pre-consent packets currently in the audio queue.
            uint n0;capture.Next(out n0);
            for(int k=0;n0>0&&k<32;k++){
              uint samples,info;ulong pos,time;IntPtr ptr;
              capture.Buffer(out ptr,out samples,out info,out pos,out time);
              capture.Release(samples);
              capture.Next(out n0);
            }
            if(n0!=0)break;
            started=clock.ElapsedMilliseconds;
            clip=new Clip();
          }
          if(clip!=null&&clock.ElapsedMilliseconds-started>=5000){
            var input=clip;clip=null;
            decoding=Task.Run(()=>input.Caption(locale));
          }
          if(decoding!=null){
            if(clock.ElapsedMilliseconds-started>15000)break;
            if(decoding.IsCompleted&&choice.Live()){
              Console.WriteLine("caption "+new JavaScriptSerializer().Serialize(decoding.Result));
              decoding=null;
            }
          }
          if(evt.WaitOne(50)){
            uint count;
            for(int n=0;n<16&&!stop.IsCompleted;n++){
              capture.Next(out count); if(count==0)break;
              uint frames,flags;ulong pos,time;IntPtr ptr;
              capture.Buffer(out ptr,out frames,out flags,out pos,out time);
              try{
                if(frames>44100)throw new InvalidOperationException();
                bool permitted=clip!=null&&clock.ElapsedMilliseconds-started<5000;
                if((flags&2)==0&&ptr!=IntPtr.Zero){
                  for(int i=0;i<frames*4;i+=4){
                    int l=Marshal.ReadInt16(ptr,i),r=Marshal.ReadInt16(ptr,i+2);
                    peak=Math.Max(peak,Math.Max(Math.Abs(l),Math.Abs(r)));
                    if(permitted)clip.Add(l,r);
                  }
                }else if(permitted)for(int i=0;i<frames;i++)clip.Add(0,0);
              }finally{capture.Release(frames);}
            }
          }
          if(clock.ElapsedMilliseconds-last>135&&!stop.IsCompleted&&choice.Live()){
            Console.WriteLine(peak<32?0:Math.Min(10,(int)Math.Ceiling(10*Math.Sqrt(peak/32768.0))));
            peak=0;last=clock.ElapsedMilliseconds;
          }
        }
      }finally{if(clip!=null)clip.Clear();client.Stop();}
    }
  }
  // Exclude our ancestors too. Selecting a launcher which owns the host
  // process tree would also include the assistant's speech output.
  [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
  struct Entry {
    public int size,usage,pid;
    public IntPtr heap;
    public int module,threads,parent,priority,flags;
    [MarshalAs(UnmanagedType.ByValTStr,SizeConst=260)] public string exe;
  }
  [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(int flags,int process);
  [DllImport("kernel32.dll")] static extern bool Process32FirstW(IntPtr snapshot,ref Entry entry);
  [DllImport("kernel32.dll")] static extern bool Process32NextW(IntPtr snapshot,ref Entry entry);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  static HashSet<int> Excluded(int host){
    var snapshot=CreateToolhelp32Snapshot(2,0);
    if(snapshot==new IntPtr(-1))throw new InvalidOperationException();
    try {
      var parents=new Dictionary<int,int>();
      var entry=new Entry{size=Marshal.SizeOf(typeof(Entry))};
      if(!Process32FirstW(snapshot,ref entry))throw new InvalidOperationException();
      do{parents[entry.pid]=entry.parent;}while(Process32NextW(snapshot,ref entry));
      if(!parents.ContainsKey(host))throw new InvalidOperationException();
      var skip=new HashSet<int>();
      int id=host;
      while(id!=0&&skip.Add(id)&&parents.TryGetValue(id,out id)){}
      return skip;
    } finally { CloseHandle(snapshot); }
  }
  public static void Run(int host) {
    var skip=Excluded(host);
    var choices=new Dictionary<string,Choice>();
    var list=new List<object>();
    int session=Process.GetCurrentProcess().SessionId;
    foreach(Process proc in Process.GetProcesses()){
      try{
        if(skip.Contains(proc.Id)||proc.SessionId!=session||proc.MainWindowHandle==IntPtr.Zero||
          System.Text.RegularExpressions.Regex.IsMatch(proc.ProcessName,@"^(TechCode|electron|ShellExperienceHost|explorer|SystemSettings|ApplicationFrameHost|dwm|LockApp|SearchHost|TextInputHost|StartMenuExperienceHost)$",System.Text.RegularExpressions.RegexOptions.IgnoreCase))continue;
        var choice=new Choice{proc=proc,window=proc.MainWindowHandle,created=proc.StartTime.ToFileTimeUtc()};
        if(!choice.Live())continue;
        var id=Guid.NewGuid().ToString();
        choices.Add(id,choice);
        list.Add(new {id,app=proc.ProcessName,pid=proc.Id});
        if(list.Count>=80)break;
      }catch{}
    }
    Console.WriteLine(new JavaScriptSerializer().Serialize(list));
    var selection=Task.Run(()=>Console.ReadLine());
    if(!selection.Wait(60000)||String.IsNullOrEmpty(selection.Result)||!choices.ContainsKey(selection.Result))return;
    Meter(choices[selection.Result]);
  }
}
`
