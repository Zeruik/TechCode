// Run from a non-elevated interactive desktop: node tests/gestures-windows.mjs
// --compile-only loads the native helper and fixture without creating windows.
// One synthetic form. No enumeration, clipboard, desktop capture or global input.
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import path from 'node:path'
import {nativeSource} from '../src/desktop.win.mjs'
import {bootstrap} from '../src/desktop.mjs'

const fixture=String.raw`
  [StructLayout(LayoutKind.Sequential)] struct GestureBox { public int left,top,right,bottom; }
  [DllImport("user32.dll",EntryPoint="GetWindowRect")]
  static extern bool GestureBounds(IntPtr h,out GestureBox box);
  static Rectangle outerBox(Form target){
    GestureBox box;
    require(GestureBounds(target.Handle,out box));
    return Rectangle.FromLTRB(box.left,box.top,box.right,box.bottom);
  }
  static void checkBoxReport(Dictionary<string,object> report,Form target){
    var actual=outerBox(target);
    require((int)report["left"]==actual.Left&&(int)report["top"]==actual.Top&&
      (int)report["width"]==actual.Width&&(int)report["height"]==actual.Height);
  }
  // The receiver independently observes the native messages. WinForms Click
  // can depend on where the user's physical mouse happens to be.
  sealed class GestureArea : Panel {
    public List<string> received=new List<string>();
    public int wheelDelta;
    public Point wheelAt;
    public GestureArea(){
      SetStyle(ControlStyles.StandardClick|ControlStyles.StandardDoubleClick,true);
    }
    protected override void WndProc(ref Message m){
      int data=unchecked((int)m.LParam.ToInt64());
      var p=new Point(unchecked((short)data),unchecked((short)(data>>16)));
      switch(m.Msg){
        case 0x0200:
          if((m.WParam.ToInt64()&1)==0)break;
          received.Add("drag "+p.X+","+p.Y);
          return;
        case 0x0201:case 0x0202:case 0x0203:case 0x0204:case 0x0205:
          received.Add(m.Msg.ToString("X")+" "+p.X+","+p.Y);
          return;
        case 0x020A:
          wheelAt=PointToClient(p);
          wheelDelta+=unchecked((short)(m.WParam.ToInt64()>>16));
          return;
      }
      base.WndProc(ref m);
    }
    public void verify(string expected){
      string actual=String.Join(";",received.ToArray());
      if(actual!=expected)throw new InvalidOperationException("Expected ["+expected+"], received ["+actual+"]");
      received.Clear();
    }
  }
  public static void TestGestures(){
    var user=new System.Security.Principal.WindowsPrincipal(System.Security.Principal.WindowsIdentity.GetCurrent());
    require(!user.IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator));
    if(!SetProcessDpiAwarenessContext((IntPtr)(-4)))SetProcessDPIAware();
    using(var f=new Form())
    using(var pad=new GestureArea())
    using(var edit=new TextBox())
    using(var link=new WindowLink()){
      var area=Screen.PrimaryScreen.WorkingArea;
      require(area.Width>=640&&area.Height>=420);
      f.Text="Gesture fixture";f.TopMost=true;f.AutoScaleMode=AutoScaleMode.None;
      f.StartPosition=FormStartPosition.Manual;f.FormBorderStyle=FormBorderStyle.Sizable;
      f.Bounds=new Rectangle(area.X+(area.Width-600)/2,area.Y+(area.Height-360)/2,430,300);
      pad.Bounds=new Rectangle(25,35,288,100);pad.BackColor=Color.AliceBlue;
      edit.Text="Orchid 7192";edit.Bounds=new Rectangle(25,151,260,32);
      f.Controls.AddRange(new Control[]{pad,edit});
      f.Show();ShowWindow(f.Handle,5);f.Activate();Application.DoEvents();
      var item=new WindowInfo{id="fixture",label=title(f.Handle),process=pid(f.Handle),handle=f.Handle};
      link.entries.Add(item.id,item);
      try{
        link.command(new Dictionary<string,object>{{"op","arm"},{"id",item.id}});
        f.Activate();Application.DoEvents();
        bool expectBlock=false;
        Action<Dictionary<string,object>> send=delegate(Dictionary<string,object> command){
          string op=(string)command["op"];
          Application.DoEvents();
          if(link.h!=f.Handle||GetForegroundWindow()!=f.Handle)throw new InvalidOperationException("focus lost before "+op);
          var see=json.Deserialize<Dictionary<string,object>>(json.Serialize(link.command(
            new Dictionary<string,object>{{"op","see"}})));
          // Client coordinates equal image pixels only for this small fixture.
          require((int)see["width"]==f.ClientSize.Width&&(int)see["height"]==f.ClientSize.Height);
          bool layout=op=="moveWindow"||op=="resizeWindow";
          if(layout){
            var observed=(Dictionary<string,object>)see["layout"];
            checkBoxReport(observed,f);
            if(expectBlock)observed["left"]=(int)observed["left"]-1;
            command.Add("observed",observed);
          }
          var result=link.command(command);
          Application.DoEvents();
          if(json.Serialize(result).Contains("\"blocked\"")!=expectBlock)
            throw new InvalidOperationException(op+(expectBlock?" was not blocked":" blocked"));
          if(layout&&!expectBlock)
            checkBoxReport(json.Deserialize<Dictionary<string,object>>(json.Serialize(result)),f);
          if(link.h!=f.Handle||GetForegroundWindow()!=f.Handle)throw new InvalidOperationException("focus lost after "+op);
        };
        var original=outerBox(f);
        send(new Dictionary<string,object>{{"op","moveWindow"},{"dx",80},{"dy",30}});
        var moved=outerBox(f);
        require(moved.Location==new Point(original.X+80,original.Y+30)&&moved.Size==original.Size&&area.Contains(moved));
        send(new Dictionary<string,object>{{"op","resizeWindow"},{"width",520},{"height",330}});
        var resized=outerBox(f);
        require(resized.Location==moved.Location&&resized.Size==new Size(520,330)&&area.Contains(resized));
        Console.WriteLine("PASS moveWindow (+80,+30), resizeWindow 520x330, outer bounds in working area");
        expectBlock=true;
        send(new Dictionary<string,object>{{"op","moveWindow"},{"dx",-10},{"dy",-5}});
        expectBlock=false;
        require(outerBox(f)==resized);
        Console.WriteLine("PASS mismatched layout snapshot blocked, target unchanged");
        int x=pad.Left+40,y=pad.Top+24;
        send(new Dictionary<string,object>{{"op","click"},{"x",x},{"y",y}});
        pad.verify("201 40,24;202 40,24");
        send(new Dictionary<string,object>{{"op","rightClick"},{"x",x},{"y",y}});
        pad.verify("204 40,24;205 40,24");
        send(new Dictionary<string,object>{{"op","doubleClick"},{"x",x},{"y",y}});
        pad.verify("201 40,24;202 40,24;203 40,24;202 40,24");
        send(new Dictionary<string,object>{{"op","wheel"},{"x",x},{"y",y},{"delta",-240}});
        require(pad.wheelDelta==-240&&pad.wheelAt==new Point(40,24));
        Console.WriteLine("PASS left, right, double click and wheel -240 at the requested control coordinates");
        send(new Dictionary<string,object>{{"op","drag"},{"x",x},{"y",y},{"toX",pad.Left+218},{"toY",pad.Top+68}});
        require(pad.received.Count>=3&&pad.received[0]=="201 40,24"&&
          pad.received[pad.received.Count-2]=="drag 218,68"&&pad.received[pad.received.Count-1]=="202 218,68");
        for(int i=1;i<pad.received.Count-1;i++)require(pad.received[i].StartsWith("drag "));
        pad.received.Clear();
        Console.WriteLine("PASS drag, held-button movement and release at destination");
        expectBlock=true;
        send(new Dictionary<string,object>{{"op","drag"},{"x",x},{"y",y},{"toX",edit.Left+34},{"toY",edit.Top+edit.Height/2}});
        expectBlock=false;
        pad.verify("");
        Console.WriteLine("PASS cross-control drag blocked without sending a mouse-down");
        send(new Dictionary<string,object>{{"op","click"},{"x",edit.Left+34},{"y",edit.Top+edit.Height/2}});
        require(edit.Focused);
        edit.Select(3,0);require(edit.SelectionLength==0);
        send(new Dictionary<string,object>{{"op","shortcut"},{"modifier","ctrl"},{"code",65}});
        require(edit.Focused&&edit.Text=="Orchid 7192"&&edit.SelectionStart==0&&edit.SelectionLength==edit.Text.Length);
        pad.verify("");
        Console.WriteLine("PASS Ctrl+A selected all original text in the focused native edit");
      }finally{
        link.stopWatch();
        if(GetProp(item.handle,prop)==link.nonce)RemoveProp(item.handle,prop);
      }
    }
  }`

if(process.platform==='win32'){
  const compileOnly=process.argv.includes('--compile-only')
  const marker='  public static void Run()'
  // Never fall through to the interactive production loop.
  assert.equal(nativeSource.split(marker).length,2)
  assert.equal(bootstrap.split('[WindowLink]::Run()').length,2)
  const source=nativeSource.replace(marker,()=>fixture+'\n'+marker)
    .replace('void require(bool v)','void require(bool v,[System.Runtime.CompilerServices.CallerLineNumber] int line=0)')
    .replace('if(!v)throw new InvalidOperationException()', 'if(!v)throw new InvalidOperationException("guard "+line)')
  const script=bootstrap.replace('[WindowLink]::Run()',compileOnly?
    "[Console]::WriteLine('Compiled gesture fixture only. No gestures executed.')":
    'try { [WindowLink]::TestGestures() } catch { [Console]::Error.WriteLine($_.Exception.InnerException.ToString()); exit 1 }')
  const result=spawnSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {input:Buffer.from(source).toString('base64')+'\n',encoding:'utf8',timeout:30000,windowsHide:true})
  if(result.status)console.log(result.stdout.trim())
  assert.equal(result.status,0,result.stderr||result.error?.message)
  console.log(result.stdout.trim())
}else console.log('SKIP Windows-only gesture fixture')
