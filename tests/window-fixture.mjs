// Manual Windows smoke test. Only the form this process created is inspected.
// No window enumeration, clipboard access, desktop capture or external input.
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {nativeSource} from '../src/desktop.win.mjs'
import {bootstrap} from '../src/desktop.mjs'
const method=`
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h,IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr dst,int x,int y,int w,int h,IntPtr src,int sx,int sy,uint rop);
  public static void TestFixture(){
    SetProcessDpiAwarenessContext((IntPtr)(-4));
    using(Form second=new Form())
    using(Form f=new Form())
    using(TextBox t=new TextBox())
    using(Button b=new Button())
    using(WindowLink w=new WindowLink()){
      f.TopMost=true; f.Text="Sample";f.ClientSize=new Size(320,180);t.Location=new Point(40,40);
      bool clicked=false;b.Bounds=new Rectangle(150,85,120,55);b.Text="Verify";b.Click+=(o,e)=>{clicked=true;};
      f.Controls.Add(b);f.Controls.Add(t);f.Show();ShowWindow(f.Handle,4);Application.DoEvents();
      var item=new WindowInfo{id="fake",process=pid(f.Handle),handle=f.Handle,label=title(f.Handle)};
      second.Text="Second fixture";second.StartPosition=FormStartPosition.Manual;
      var area=Screen.AllScreens[Screen.AllScreens.Length-1].WorkingArea;
      second.Location=new Point(area.X+470,area.Y+70);second.Show();
      w.entries.Add("second",new WindowInfo{id="second",process=pid(second.Handle),handle=second.Handle,label=title(second.Handle)});
      w.entries.Add(item.id,item);
      w.command(new Dictionary<string,object>{{"op","arm"},{"id","fake"},{"others",new string[]{"second"}}});
      require(w.h==f.Handle);
      f.Activate();Application.DoEvents();
      string msg=json.Serialize(w.shot());
      require(msg.Length>512);
      w.command(new Dictionary<string,object>{{"op","click"},{"x",45},{"y",45}});
      Application.DoEvents();w.shot();
      w.command(new Dictionary<string,object>{{"op","type"},{"text","Test"}});
      Application.DoEvents();require(t.Text=="Test");
      w.shot();w.command(new Dictionary<string,object>{{"op","click"},{"x",190},{"y",105}});
      Application.DoEvents();require(clicked);
      foreach(var monitor in Screen.AllScreens){
        f.Location=new Point(monitor.WorkingArea.X+40,monitor.WorkingArea.Y+40);
        f.Activate();Application.DoEvents();w.update();
        string view=json.Serialize(w.shot());
        require((string)json.Deserialize<Dictionary<string,object>>(view)["monitor"]==monitor.DeviceName);
        clicked=false;
        w.command(new Dictionary<string,object>{{"op","move"},{"x",185},{"y",105}});
        Point visiblePointer=w.pointer;require(visiblePointer.X>=0&&!clicked);Application.DoEvents();w.Refresh();Thread.Sleep(90);Application.DoEvents();
        using(var pixels=new Bitmap(1,1)){
          using(var g=Graphics.FromImage(pixels)){
            IntPtr src=GetDC(IntPtr.Zero),dst=g.GetHdc();
            try{require(BitBlt(dst,0,0,1,1,src,w.Left+visiblePointer.X+7,w.Top+visiblePointer.Y+10,0x40CC0020));}
            finally{g.ReleaseHdc(dst);ReleaseDC(IntPtr.Zero,src);}
          }
          Color dot=pixels.GetPixel(0,0);Console.Error.WriteLine(monitor.DeviceName+" "+dot);require(dot.R>dot.G+50&&dot.R>dot.B+25);
        }
        w.shot();
        w.command(new Dictionary<string,object>{{"op","click"},{"x",190},{"y",105}});
        Application.DoEvents();require(clicked);
        Console.WriteLine("Verified pointer and target click on "+monitor.DeviceName);
      }
      using(Form cover=new Form()){
        cover.FormBorderStyle=FormBorderStyle.None;cover.StartPosition=FormStartPosition.Manual;
        cover.Bounds=f.RectangleToScreen(f.ClientRectangle);cover.TopMost=true;cover.Show();cover.Activate();
        Application.DoEvents();w.shot();clicked=false;
        object result=w.command(new Dictionary<string,object>{{"op","click"},{"x",190},{"y",105}});
        Application.DoEvents();require(!clicked&&json.Serialize(result).Contains("blocked"));
        Console.WriteLine("Covered input withheld");
      }
      w.command(new Dictionary<string,object>{{"op","see"},{"window",2}});require(w.h==second.Handle);
      w.command(new Dictionary<string,object>{{"op","see"},{"window",1}});require(w.h==f.Handle);
      var summary=w.command(new Dictionary<string,object>{{"op","see"},{"window",0}});
      require(!w.frame&&json.Serialize(summary).Length>1000);
      Console.WriteLine("Two selected native windows switched and recaptured; read-only overview generated.");
      f.Text="Password";bool failed=false;try{w.shot();}catch{failed=true;}require(failed);
    }
    Console.WriteLine("Local form capture, targeted click, text and privacy check passed.");
  }`
if(process.platform==='win32'){
  const script=bootstrap.replace('[WindowLink]::Run()','try { [WindowLink]::TestFixture() } catch { [Console]::Error.WriteLine($_.Exception.InnerException.ToString()); exit 1 }')
  const source=nativeSource.replace('  public static void Run()',method+'\n  public static void Run()')
    .replace('void require(bool v)','void require(bool v,[System.Runtime.CompilerServices.CallerLineNumber] int line=0)').replace('if(!v)throw new InvalidOperationException()', 'if(!v)throw new InvalidOperationException("guard "+line)')
  const r=spawnSync('powershell.exe',['-noprofile','-noninteractive','-sta','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {input:Buffer.from(source).toString('base64')+'\n',windowsHide:true,timeout:30000,encoding:'utf8'})
  assert.equal(r.status,0,r.stderr)
  console.log(r.stdout.trim())
}
