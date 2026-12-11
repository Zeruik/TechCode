export const nativeSource=String.raw`
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

public class WindowLink : Form {
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int L,T,W,H; }
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int mode);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref Point p);
  [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr h, ref Point p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,int flag);
  [DllImport("user32.dll")] static extern IntPtr ChildWindowFromPointEx(IntPtr h,Point p,uint skip);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h,IntPtr dc,int flags);
  [DllImport("user32.dll")] static extern bool GetWindowDisplayAffinity(IntPtr h,out uint affinity);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder t,int n);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder t,int n);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h,int attr);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool PostMessage(IntPtr h,uint m,IntPtr a,IntPtr b);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool SetProp(IntPtr h,string name,IntPtr v);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr GetProp(IntPtr h,string name);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr RemoveProp(IntPtr h,string name);
  delegate bool WindowTest(IntPtr h,IntPtr arg);
  [DllImport("user32.dll")] static extern bool EnumWindows(WindowTest cb, IntPtr arg);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h,WindowTest cb,IntPtr arg);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h,int attr,out int v,int length);
  protected override bool ShowWithoutActivation {get{return true;}}
  protected override CreateParams CreateParams {
    get { var p=base.CreateParams; p.ExStyle|=0x08000000|0x20|0x80; return p; }
  }
  static JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=3500000};
  static readonly string prop="TechCodeLease";
  static Regex forbidden=new Regex(@"(?i)techcode|electron|consent|^explorer$|^searchhost$|^startmenu|shellhost|taskmgr|^regedit$|^mmc$|^cmd$|terminal|powershell|pwsh|conhost|credential|pass(word|wd|key)|keepass|bitwarden|1password|authenticator|log.?in|sign.?in|captcha|登录|密码|验证码");
  static string title(IntPtr h){
    StringBuilder s=new StringBuilder(512);
    GetWindowText(h,s,s.Capacity);
    return s.ToString();
  }
  static int pid(IntPtr h){int id;GetWindowThreadProcessId(h,out id);return id;}
  static void require(bool v){if(!v)throw new InvalidOperationException();}
  public class WindowInfo {
    public string id, app, label;
    public int process;
    internal IntPtr handle;
  }
  IntPtr h, focus, nonce;
  int process;
  bool frame;
  Bitmap badge;
  Point pointer=new Point(-1,-1);
  Size captured;
  Size display;
  Dictionary<string,WindowInfo> entries=new Dictionary<string,WindowInfo>();
  public WindowLink(){
    ShowInTaskbar=false; FormBorderStyle=FormBorderStyle.None;
    TopMost=true; StartPosition=FormStartPosition.Manual; BackColor=Color.Lime;
    TransparencyKey=Color.Lime; Opacity=.78; DoubleBuffered=true;
    nonce=(IntPtr)Process.GetCurrentProcess().Id;
  }
  protected override void OnPaint(PaintEventArgs e){
    Graphics g=e.Graphics;
    using(Pen border=new Pen(Color.Crimson,6)) g.DrawRectangle(border,2,2,Width-4,Height-4);
    g.FillRectangle(Brushes.Crimson,0,0,200,23);
    using(Font f=new Font("Segoe UI",13,FontStyle.Bold,GraphicsUnit.Pixel)){
      g.DrawString("TechCode   |   Ctrl + Alt + F8",f,Brushes.White,9,3);
      if(pointer.X>=0){
        int x=pointer.X,y=pointer.Y;
        Point[] arrow={new Point(x,y),new Point(x+5,y+20),new Point(x+19,y+10)};
        g.FillPolygon(Brushes.Crimson,arrow);g.DrawPolygon(Pens.White,arrow);
        if(badge!=null)g.DrawImage(badge,x+5,y+14,26,26);
        else {g.FillEllipse(Brushes.Crimson,x+6,y+14,21,21);g.DrawString("T",f,Brushes.White,x+10,y+16);}
      }
    }
  }
  static Rectangle bounds(IntPtr h){
    int cloak;uint affinity;
    require(IsWindowVisible(h)&&IsWindowEnabled(h)&&!IsIconic(h)&&!IsHungAppWindow(h));
    require(DwmGetWindowAttribute(h,14,out cloak,4)!=0||cloak==0);
    require(!GetWindowDisplayAffinity(h,out affinity)||affinity==0);
    require(!forbidden.IsMatch(title(h)));
    Rect r; Point p=new Point();
    require(GetClientRect(h,out r)&&ClientToScreen(h,ref p));
    require(r.W>=100&&r.H>=80&&r.W<=8192&&r.H<=8192&&r.W*r.H<=18000000);
    var a=new Rectangle(p.X,p.Y,r.W,r.H);
    require(SystemInformation.VirtualScreen.IntersectsWith(a));
    return a;
  }
  WindowInfo entry(IntPtr x){
    try{
      bounds(x);
      if(GetAncestor(x,3)!=x||string.IsNullOrWhiteSpace(title(x)))return null;
      using(Process app=Process.GetProcessById(pid(x))){
        if(forbidden.IsMatch(app.ProcessName)||app.Id==Process.GetCurrentProcess().Id)return null;
        var item=new WindowInfo{id=Guid.NewGuid().ToString(),app=app.ProcessName,process=app.Id,label=title(x),handle=x};
        entries.Add(item.id,item);return item;
      }
    }catch{return null;}
  }
  void update(){
    require(pid(h)==process&&GetProp(h,prop)==nonce);
    Rectangle box=bounds(h);
    if(Bounds!=box){if(Size!=box.Size)frame=false;Bounds=box;Invalidate();}
  }
  void check(){
    update();
    bool safe=true;
    EnumChildWindows(h,delegate(IntPtr child,IntPtr arg){
      if(IsWindowVisible(child)&&(GetWindowLong(child,-16)&32)!=0){
        StringBuilder cls=new StringBuilder(256);
        GetClassName(child,cls,cls.Capacity);
        if(cls.ToString().ToLowerInvariant().Contains("edit"))safe=false;
      }
      return safe;
    },IntPtr.Zero);
    require(safe);
  }
  object shot(){
    check();
    captured=Size;
    double k=Math.Min(1.0,1280.0/Math.Max(Width,Height));
    display=new Size((int)(Width*k),(int)(Height*k));
    using(Bitmap b=new Bitmap(Width,Height,PixelFormat.Format24bppRgb)){
      using(Graphics g=Graphics.FromImage(b)){
        IntPtr dc=g.GetHdc();try{require(PrintWindow(h,dc,3));}finally{g.ReleaseHdc(dc);}
      }
      check();require(captured==Size);
      using(Bitmap thumb=new Bitmap(b,display))
      using(MemoryStream s=new MemoryStream()){
        thumb.Save(s,ImageFormat.Jpeg);
        frame=true;
        return new {width=display.Width,height=display.Height,jpeg=Convert.ToBase64String(s.ToArray())};
      }
    }
  }
  void post(uint msg,int a,int b){
    require(GetProp(h,prop)==nonce&&pid(focus)==process&&GetAncestor(focus,2)==h&&IsWindowEnabled(h)&&IsWindowEnabled(focus));
    require(PostMessage(focus,msg,(IntPtr)a,(IntPtr)b));
  }
  void point(int x,int y){
    require(x>=0&&x<display.Width&&y>=0&&y<display.Height);
    pointer=new Point(x*Width/display.Width,y*Height/display.Height);Refresh();
    Point screen=pointer;require(ClientToScreen(h,ref screen));
    focus=h;
    for(int i=0;i<24;i++){
      Point p=screen;require(ScreenToClient(focus,ref p));
      var next=ChildWindowFromPointEx(focus,p,7);
      if(next==focus)break;
      require(next!=IntPtr.Zero&&pid(next)==process&&GetAncestor(next,2)==h);
      focus=next;
    }
  }
  object command(Dictionary<string,object> a){
    var op=(string)a["op"];
    if(op=="list"){
      require(h==IntPtr.Zero);entries.Clear();
      EnumWindows(delegate(IntPtr x,IntPtr unused){entry(x);return entries.Count<200;},IntPtr.Zero);
      return entries.Values;
    }
    if(op=="arm"){
      require(h==IntPtr.Zero);
      var w=entries[(string)a["id"]];
      require(pid(w.handle)==w.process&&title(w.handle)==w.label&&SetProp(w.handle,prop,nonce));
      h=w.handle;process=w.process;focus=h;entries.Clear();
      if(a.ContainsKey("badge")&&!String.IsNullOrEmpty((string)a["badge"])){
        using(var s=new MemoryStream(Convert.FromBase64String((string)a["badge"])))
        using(var image=Image.FromStream(s))badge=new Bitmap(image);
      }
      check();Show();ShowWindow(Handle,4);require(IsWindowVisible(Handle));Refresh();return true;
    }
    require(h!=IntPtr.Zero);
    if(op=="see")return shot();
    check();require(frame&&captured==Size);
    if(op=="click"||op=="wheel"){
      point((int)a["x"],(int)a["y"]);
      var p=pointer;require(ClientToScreen(h,ref p));
      if(op=="wheel")post(0x20a,(int)a["delta"]<<16,(p.X&65535)|(p.Y<<16));
      else{
        require(ScreenToClient(focus,ref p));
        int at=(p.X&65535)|(p.Y<<16);
        var cls=new StringBuilder(256);
        GetClassName(focus,cls,cls.Capacity);
        // Native push buttons may discard posted mouse-up if the physical cursor is elsewhere.
        if(Regex.IsMatch(cls.ToString(),@"^(Button$|WindowsForms[0-9]+\.BUTTON\.)",RegexOptions.IgnoreCase))
          post(0x00F5,0,0); // BM_CLICK uses the already checked child handle.
        else {post(0x200,0,at);post(0x201,1,at);post(0x202,0,at);}
      }
    }else if(op=="type"){
      foreach(char ch in (string)a["text"])post(0x102,(int)ch,1);
    }else if(op=="key"){
      int code=(int)a["code"]; post(0x100,code,1);post(0x101,code,unchecked((int)0xc0000001));
    }else throw new InvalidOperationException();
    return true;
  }
  public static void Run(){
    var principal=new System.Security.Principal.WindowsPrincipal(System.Security.Principal.WindowsIdentity.GetCurrent());
    require(!principal.IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator));
    SetProcessDPIAware();
    using(WindowLink w=new WindowLink()){
      try{
        var input=System.Threading.Tasks.Task.Run(()=>Console.ReadLine());
        while(!w.IsDisposed){
          if(input.IsCompleted){
            string line=input.Result;if(line==null)break;
            var data=w.command(json.Deserialize<Dictionary<string,object>>(line));
            Console.WriteLine(json.Serialize(data));
            input=System.Threading.Tasks.Task.Run(()=>Console.ReadLine());
          }
          if(w.h!=IntPtr.Zero)w.update();
          Application.DoEvents();Thread.Sleep(45);
        }
      }finally{if(w.h!=IntPtr.Zero&&GetProp(w.h,prop)==w.nonce)RemoveProp(w.h,prop);}
    }
  }
}
`
