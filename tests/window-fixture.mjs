// Manual Windows smoke test. Only the form this process created is inspected.
// No window enumeration, clipboard access, desktop capture or external input.
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {nativeSource} from '../src/desktop.win.mjs'
import {bootstrap} from '../src/desktop.mjs'
const method=`
  public static void TestFixture(){
    SetProcessDPIAware();
    using(Form f=new Form())
    using(TextBox t=new TextBox())
    using(Button b=new Button())
    using(WindowLink w=new WindowLink()){
      f.Text="Sample";f.ClientSize=new Size(320,180);t.Location=new Point(40,40);
      bool clicked=false;b.Bounds=new Rectangle(150,85,120,55);b.Text="Verify";b.Click+=(o,e)=>{clicked=true;};
      f.Controls.Add(b);f.Controls.Add(t);f.Show();ShowWindow(f.Handle,4);Application.DoEvents();
      var item=new WindowInfo{id="fake",process=pid(f.Handle),handle=f.Handle,label=title(f.Handle)};
      w.entries.Add(item.id,item);
      w.command(new Dictionary<string,object>{{"op","arm"},{"id","fake"}});
      require(w.h==f.Handle);
      string msg=json.Serialize(w.shot());
      require(msg.Length>512);
      w.command(new Dictionary<string,object>{{"op","click"},{"x",45},{"y",45}});
      Application.DoEvents();w.shot();
      w.command(new Dictionary<string,object>{{"op","type"},{"text","Test"}});
      Application.DoEvents();require(t.Text=="Test");
      w.shot();w.command(new Dictionary<string,object>{{"op","click"},{"x",190},{"y",105}});
      Application.DoEvents();require(clicked);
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
