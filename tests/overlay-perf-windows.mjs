// Interactive opt-in benchmark. Only this process' test window is painted/read.
// Never enumerate other applications, take desktop screenshots or inject input.
import assert from 'node:assert/strict'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {nativeSource} from '../src/desktop.win.mjs'
import {bootstrap} from '../src/desktop.mjs'

const fixture=String.raw`
  static void timing(string label, int count, Action<int> step, int interval=0){
    var proc=Process.GetCurrentProcess(); var samples=new List<double>();
    var cpu=proc.TotalProcessorTime;
    Stopwatch t=Stopwatch.StartNew();
    for(int i=0;i<count;i++){
      var one=Stopwatch.StartNew();step(i);Application.DoEvents();
      var ms=one.Elapsed.TotalMilliseconds;samples.Add(ms);
      if(interval>ms)System.Threading.Thread.Sleep(interval-(int)ms);
    }
    var total=t.Elapsed.TotalMilliseconds;
    double cost=(proc.TotalProcessorTime-cpu).TotalMilliseconds;
    samples.Sort();
    Console.WriteLine(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new{
      label=label,n=count,elapsed=Math.Round(total,1),cpu=Math.Round(cost,1),
      p50=Math.Round(samples[count/2],3),p95=Math.Round(samples[(int)Math.Ceiling(count*.95)-1],3),
      max=Math.Round(samples[count-1],3),late=samples.FindAll(v=>v>16.67).Count
    }));
  }
  public static void Bench(){
    var user=new System.Security.Principal.WindowsPrincipal(System.Security.Principal.WindowsIdentity.GetCurrent());
    require(!user.IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator));
    if(!SetProcessDpiAwarenessContext((IntPtr)(-4)))SetProcessDPIAware();
    using(var f=new Form())
    using(var w=new WindowLink()){
      var area=Screen.PrimaryScreen.WorkingArea;
      f.Text="Frame fixture";f.TopMost=false;f.AutoScaleMode=AutoScaleMode.None;
      f.StartPosition=FormStartPosition.Manual;
      f.Bounds=new Rectangle(area.X+45,area.Y+64,Math.Min(1170,area.Width-100),Math.Min(718,area.Height-110));
      f.BackColor=Color.AliceBlue;
      f.Controls.Add(new Label{Text="Pointer feedback / test window",AutoSize=true,Location=new Point(35,45)});

      f.Show();ShowWindow(f.Handle,4);Application.DoEvents();
      var item=new WindowInfo{id="fixture",label=title(f.Handle),process=pid(f.Handle),handle=f.Handle};
      w.entries.Add(item.id,item);
      try{
        w.command(new Dictionary<string,object>{{"op","arm"},{"id",item.id}});
        timing("idle",100,i=>w.update(),20);
        Console.WriteLine("surface="+w.Width+"x"+w.Height);
        Func<int,Point> pos=i=>new Point(5+(i*8)%(w.Width-45),60+i%(w.Height-105));
        for(int run=0;run<2;run++){
          timing("old-refresh",240,i=>{w.pointer=pos(i);w.Refresh();});
          timing("cursor-only",240,i=>w.drawPointer(pos(i)));
          using(var diff=new Bitmap(w.Width,w.Height))
          using(var full=new Bitmap(w.Width,w.Height)){
            w.DrawToBitmap(diff,w.ClientRectangle);
            w.Refresh();w.DrawToBitmap(full,w.ClientRectangle);
            for(int y=0;y<w.Height;y+=3)for(int x=0;x<w.Width;x+=3)
              require(diff.GetPixel(x,y)==full.GetPixel(x,y));
          }
        }
        timing("read",24,i=>w.shot());
      }finally{
        w.stopDisplay();
        if(GetProp(item.handle,prop)==w.nonce)RemoveProp(item.handle,prop);
      }
    }
  }`

if (process.platform==='win32'){
  const marker='  public static void Run()'
  assert.equal(nativeSource.split(marker).length,2)
  assert.equal(bootstrap.split('[WindowLink]::Run()').length,2)
  const source=nativeSource.replace(marker,()=>fixture+'\n'+marker)
  const script=bootstrap.replace('[WindowLink]::Run()',
    'try { [WindowLink]::Bench() } catch { [Console]::Error.WriteLine($_.Exception.InnerException.ToString()); exit 1 }')
  const result=spawnSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {input:Buffer.from(source).toString('base64')+'\n',encoding:'utf8',timeout:60000,windowsHide:true})
  console.log(result.stdout.trim())
  assert.equal(result.status,0,result.stderr||result.error?.message)
}else console.log('SKIP Windows-only overlay benchmark')
