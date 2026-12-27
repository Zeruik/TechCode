import {guardSource} from './desktop.guard.win.mjs'
import {layoutSource} from './desktop.layout.win.mjs'
import {calculatorSource} from './desktop.calculator.win.mjs'
import {controlSource} from './desktop.controls.win.mjs'
import {gestureSource} from './desktop.gestures.win.mjs'
import {monitorSource} from './desktop.monitor.win.mjs'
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
using UI=System.Windows.Automation;

public class WindowLink : Form {
  bool buttonsOnly;
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int L,T,W,H; }
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int width,int height,uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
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
    public string id, app, label, monitor, windowKey;
    public bool fitsScreen;
    public int process;
    internal IntPtr handle,keypad;
    internal int keypadOwner;
    internal bool pinned;
  }
  IntPtr h, focus, nonce;
  int process;
  bool frame;
  Bitmap badge;
  bool escape,guide;
  Rectangle indicated=Rectangle.Empty;
  static void stopBadge(Graphics g,int width,string scope,bool escape){
    // Draw the current emergency key only. An unregistered key must never
    // be advertised as a way to revoke access to a selected window.
    string key=escape?"Esc":"Ctrl+Alt+F8";
    using(Font font=new Font("Microsoft YaHei UI",12,FontStyle.Bold,GraphicsUnit.Pixel))
    using(Brush fill=new SolidBrush(Color.FromArgb(155,20,46)))
    using(var path=new System.Drawing.Drawing2D.GraphicsPath()){
      string s="TechCode   ·   "+scope+"   ·   "+key+" 停止";
      if(g.MeasureString(s,font).Width+30>width)s="TechCode  ·  "+key+" 停止";
      if(g.MeasureString(s,font).Width+20>width)s=key+" 停止";
      if(g.MeasureString(s,font).Width+12>width)s=key;
      int w=Math.Min(width-6,(int)Math.Ceiling(g.MeasureString(s,font).Width)+22),x=(width-w)/2;
      path.AddArc(x,1,22,22,90,180);
      path.AddArc(x+w-22,1,22,22,270,180);path.CloseFigure();
      g.FillPath(fill,path);
      using(StringFormat f=new StringFormat()){
        f.Alignment=StringAlignment.Center;f.LineAlignment=StringAlignment.Center;f.FormatFlags=StringFormatFlags.NoWrap;
        g.DrawString(s,font,Brushes.White,new Rectangle(x,1,w,22),f);
      }
    }
  }
  Point pointer=new Point(-1,-1);
  Size captured;
  Size display;
  Dictionary<string,WindowInfo> entries=new Dictionary<string,WindowInfo>();
  List<WindowInfo> granted=new List<WindowInfo>();
  public WindowLink(){
    ShowInTaskbar=false; FormBorderStyle=FormBorderStyle.None;
    TopMost=true; StartPosition=FormStartPosition.Manual; BackColor=Color.Lime;
    TransparencyKey=Color.Lime; Opacity=.78; DoubleBuffered=true;
    nonce=(IntPtr)Process.GetCurrentProcess().Id;
  }
  protected override void OnPaint(PaintEventArgs e){
    Graphics g=e.Graphics;
    if(indicators.Count==0)using(Pen border=new Pen(Color.Crimson,3)) g.DrawRectangle(border,1,1,Width-3,Height-3);
    if(!indicated.IsEmpty){
      Rectangle box=indicated;
      box.Inflate(2,2);
      using(Pen under=new Pen(Color.White,5))g.DrawRectangle(under,box);
      using(Pen over=new Pen(Color.Crimson,3))g.DrawRectangle(over,box);
    }
    int index=granted.FindIndex(w=>w.handle==h);
    if(sharedScreen==null&&indicators.Count==0)stopBadge(g,Width,guide?"仅指引 · 手动点击":granted.Count>1&&index>=0?"共享窗口 "+(index+1)+"/"+granted.Count:"共享窗口",escape);
    if(pointer.X>=0&&e.ClipRectangle.IntersectsWith(pointerBounds(pointer))){
      using(Font f=new Font("Segoe UI",13,FontStyle.Bold,GraphicsUnit.Pixel)){
        int x=pointer.X,y=pointer.Y;
        Point[] arrow={new Point(x,y),new Point(x+5,y+20),new Point(x+19,y+10)};
        g.FillPolygon(Brushes.Crimson,arrow);g.DrawPolygon(Pens.White,arrow);
        if(badge!=null)g.DrawImage(badge,x+5,y+14,26,26);
        else {g.FillEllipse(Brushes.Crimson,x+6,y+14,21,21);g.DrawString("T",f,Brushes.White,x+10,y+16);}
      }
    }
  }
  static Rectangle pointerBounds(Point p){return new Rectangle(p.X-3,p.Y-3,43,49);}
  void drawPointer(Point next){
    if(pointer==next)return;
    if(pointer.X>=0)Invalidate(pointerBounds(pointer));
    pointer=next;
    if(next.X>=0)Invalidate(pointerBounds(next));
    Update();
  }
  Rectangle bounds(IntPtr h){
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
    if(sharedScreen!=null){ensureDisplay();require(sharedScreen.box.Contains(a)&&GetAncestor(h,3)==h);}
    return a;
  }
  WindowInfo entry(IntPtr x){
    try{
      var client=bounds(x);
      var display=Screen.FromHandle(x);
      if(GetAncestor(x,3)!=x||string.IsNullOrWhiteSpace(title(x)))return null;
      using(Process app=Process.GetProcessById(pid(x))){
        if(forbidden.IsMatch(app.ProcessName)||app.Id==Process.GetCurrentProcess().Id)return null;
        var item=new WindowInfo{id=Guid.NewGuid().ToString(),app=app.ProcessName,process=app.Id,label=title(x),monitor=display.DeviceName,fitsScreen=display.Bounds.Contains(client),handle=x,windowKey=app.Id+":"+x.ToInt64()};
        mapCalculator(item);
        entries.Add(item.id,item);return item;
      }
    }catch{return null;}
  }
  bool betweenDisplays,restorePointer;
  void update(){
    require(pid(h)==process&&GetProp(h,prop)==nonce);
    Rectangle box=bounds(h);
    betweenDisplays=!verifyIndicator(box);
    // A named control may be re-resolved after geometry changes. Never reset
    // the original observation age, focus history or authorization.
    if(controlView!=null&&!matchesView(controlView,buttonsOnly?controlView.client:box,true))controlView.expired=true;
    if(frame&&gestureView!=null&&!matchesView(gestureView,box))gestureView.expired=true;
    if(betweenDisplays||Bounds!=box){
      frame=false;pointer=new Point(-1,-1);
      if(betweenDisplays){
        if(Visible){restorePointer=true;Hide();}
        return;
      }
      Bounds=box;Invalidate();
    }
    if(restorePointer){restorePointer=false;Show();ShowWindow(Handle,4);}
  }
  void check(){
    update();
    require(!betweenDisplays);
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
  // Keep only the current authorized preview in process. Compare a small
  // area of the actual new render before using an old coordinate. No OCR,
  // no raw frames in receipts, no second image sent to the provider.
  Bitmap preview;
  void discardPreview(){
    if(preview!=null){preview.Dispose();preview=null;}
  }
  void paintWindow(Bitmap b){
    using(Graphics g=Graphics.FromImage(b)){
      IntPtr dc=g.GetHdc();try{require(PrintWindow(h,dc,3));}finally{g.ReleaseHdc(dc);}
    }
  }
  void verifyPixels(Point start,Point end){
    require(preview!=null&&preview.Size==display&&Size==captured&&bounds(h)==Bounds);
    using(Bitmap raw=new Bitmap(Width,Height,PixelFormat.Format24bppRgb)){
      paintWindow(raw);
      using(Bitmap latest=new Bitmap(raw,display)){
        foreach(Point pt in (start==end?new[]{start}:new[]{start,end})){
          int x=(pt.X-Left)*display.Width/Width,y=(pt.Y-Top)*display.Height/Height;
          require(x>=0&&x<display.Width&&y>=0&&y<display.Height);
          // Never fall through to a blind click on a changed or empty frame.
          bool varied=false;int first=preview.GetPixel(x,y).ToArgb();
          for(int j=Math.Max(0,y-24);j<Math.Min(display.Height,y+25);j++)
            for(int i=Math.Max(0,x-48);i<Math.Min(display.Width,x+49);i++){
              int val=preview.GetPixel(i,j).ToArgb();
              require(val==latest.GetPixel(i,j).ToArgb());
              if(val!=first)varied=true;
            }
          require(varied||seenParts!=null&&seenParts.Count>1);
        }
      }
    }
  }
  object shot(){
    check();
    discardPreview();
    recordGestureView();
    captured=Size;
    double k=Math.Min(1.0,1280.0/Math.Max(Width,Height));
    display=new Size((int)(Width*k),(int)(Height*k));
    using(Bitmap b=new Bitmap(Width,Height,PixelFormat.Format24bppRgb)){
      paintWindow(b);
      check();require(captured==Size);
      using(Bitmap thumb=new Bitmap(b,display))
      using(MemoryStream s=new MemoryStream()){
        thumb.Save(s,ImageFormat.Jpeg);
        if(gestureView!=null)preview=(Bitmap)thumb.Clone();
        frame=true;
        var screens=new List<object>();
        foreach(var screen in Screen.AllScreens){
          Rectangle bnd=screen.Bounds;
          screens.Add(new {id=screen.DeviceName,primary=screen.Primary,x=bnd.X,y=bnd.Y,width=bnd.Width,height=bnd.Height});
        }
        return new {layout=layoutInfo(),width=display.Width,height=display.Height,monitor=Screen.FromHandle(h).DeviceName,screens=screens,foreground=GetForegroundWindow()==h,jpeg=Convert.ToBase64String(s.ToArray())};
      }
    }
  }
  object overview(){
    int columns=Math.Min(2,granted.Count),rows=(granted.Count+columns-1)/columns;
    int tileW=640,tileH=Math.Min(400,1280/rows);
    using(var sheet=new Bitmap(columns*tileW,rows*tileH))
    using(var g=Graphics.FromImage(sheet))
    using(var font=new Font("Segoe UI",14))
    using(var stream=new MemoryStream()){
      g.Clear(Color.FromArgb(32,32,32));
      var original=h;var originalFocus=focus;int originalProcess=process;
      try{
        for(int i=0;i<granted.Count;i++){
          var w=granted[i];h=w.handle;process=w.process;focus=h;
          var data=json.Deserialize<Dictionary<string,object>>(json.Serialize(shot()));
          int x=i%columns*tileW,y=i/columns*tileH;
          using(var src=new MemoryStream(Convert.FromBase64String((string)data["jpeg"])))
          using(var img=Image.FromStream(src)){
            double scale=Math.Min((double)tileW/img.Width,(double)(tileH-30)/img.Height);
            g.DrawImage(img,x,y+30,(int)(img.Width*scale),(int)(img.Height*scale));
          }
          g.DrawString((i+1)+" | "+w.app+" | "+data["monitor"],font,Brushes.White,x+6,y+3);
        }
      }finally{h=original;process=originalProcess;focus=originalFocus;frame=false;pointer=new Point(-1,-1);update();Invalidate();}
      sheet.Save(stream,ImageFormat.Jpeg);
      return new {width=sheet.Width,height=sheet.Height,jpeg=Convert.ToBase64String(stream.ToArray())};
    }
  }
  void post(uint msg,int a,int b){
    if(sharedScreen!=null)require(bounds(h)==Bounds);
    require(GetProp(h,prop)==nonce&&pid(focus)==process&&GetAncestor(focus,2)==h&&IsWindowEnabled(h)&&IsWindowEnabled(focus));
    beforeInput();
    require(PostMessage(focus,msg,(IntPtr)a,(IntPtr)b));
  }
  void point(int x,int y){
    require(x>=0&&x<display.Width&&y>=0&&y<display.Height);
    drawPointer(new Point(x*Width/display.Width,y*Height/display.Height));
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
  ${calculatorSource}
  ${controlSource}
  ${gestureSource}
  ${guardSource}
  ${layoutSource}
  ${monitorSource}
  // The discovery list contains no control views or bitmaps. Resolve its
  // original ordinal only on an explicit read. "granted" still holds at most
  // eight actual targets, irrespective of how many windows were discovered.
  List<WindowInfo> catalogue;
  bool bindObservation(Dictionary<string,object> a){
    int index=(int)a["window"]-1;
    require(index>=0&&index<catalogue.Count&&!displayChanged);
    var target=catalogue[index];
    int slot=granted.IndexOf(target);
    require(pid(target.handle)==target.process&&GetAncestor(target.handle,3)==target.handle);
    if(slot<0){
      if(granted.Count>=8)return false;
      var area=pickDisplay(listedDisplays,displays(),target.monitor);
      require(indicators.ContainsKey(area.id)&&area.box.Contains(bounds(target.handle)));
      require(target.fitsScreen&&title(target.handle)==target.label);
      require(target.keypad==IntPtr.Zero||calculatorChild(target.keypad,target.handle,target.keypadOwner));
      require(SetProp(target.handle,prop,nonce));
      slot=granted.Count;granted.Add(target);
    }
    require(GetProp(target.handle,prop)==nonce);
    if(h==IntPtr.Zero){
      h=target.handle;process=target.process;focus=h;
      check();Show();ShowWindow(Handle,4);require(IsWindowVisible(Handle));Refresh();
    }
    a["window"]=slot+1;
    return true;
  }
  object command(Dictionary<string,object> a){
    var op=(string)a["op"];
    if(op=="monitors")return monitorList();
    if(op=="allDisplays"){markDesktop((bool)a["escape"]);return true;}
    if(op=="list"){
      require(h==IntPtr.Zero);entries.Clear();
      EnumWindows(delegate(IntPtr x,IntPtr unused){entry(x);return entries.Count<200;},IntPtr.Zero);
      if(a.ContainsKey("waiting")){
        // Disabled Chromium owners are frequently waiting for first-run or
        // profile dialogs. No title or control lease for these placeholders.
        var result=new List<WindowInfo>(entries.Values);
        EnumWindows(delegate(IntPtr x,IntPtr unused){
          try{
            if(!IsWindowVisible(x)||IsWindowEnabled(x)||IsIconic(x)||GetAncestor(x,3)!=x||!windowClass(x).StartsWith("Chrome_WidgetWin_"))return true;
            using(Process app=Process.GetProcessById(pid(x))){
              string name=app.ProcessName.ToLowerInvariant();
              if(name=="msedge"||name=="chrome")
                result.Add(new WindowInfo{id="waiting:"+Guid.NewGuid().ToString(),label="",app=name,windowKey=app.Id+":"+x.ToInt64()});
            }
          }catch{}
          return result.Count<240;
        },IntPtr.Zero);
        return result;
      }
      return entries.Values;
    }
    if(op=="arm"){
      require(h==IntPtr.Zero);
      escape=a.ContainsKey("escape")&&a["escape"] is bool&&(bool)a["escape"];
      guide=a.ContainsKey("guide")&&a["guide"] is bool&&(bool)a["guide"];
      require(!guide||(!escape&&!a.ContainsKey("monitor")));
      if(a.ContainsKey("badge")&&!String.IsNullOrEmpty((string)a["badge"])){
        using(var s=new MemoryStream(Convert.FromBase64String((string)a["badge"])))
        using(var image=Image.FromStream(s))badge=new Bitmap(image);
      }
      if(a.ContainsKey("catalogue")){
        require(indicators.Count>0&&!displayChanged&&catalogue==null&&!a.ContainsKey("monitor")&&!a.ContainsKey("named"));
        catalogue=new List<WindowInfo>{entries[(string)a["id"]]};
        foreach(string id in (System.Collections.IEnumerable)a["others"]){
          var next=entries[id];
          require(catalogue.Count<200&&!catalogue.Contains(next));catalogue.Add(next);
        }
        entries.Clear();
        if(a.ContainsKey("hostPid")&&a.ContainsKey("hostWindow"))watchHost((int)a["hostPid"],(string)a["hostWindow"]);
        return true;
      }
      var w=entries[(string)a["id"]];
      require(w.keypad==IntPtr.Zero||calculatorChild(w.keypad,w.handle,w.keypadOwner));
      require(pid(w.handle)==w.process&&title(w.handle)==w.label&&SetProp(w.handle,prop,nonce));
      granted.Add(w);
      if(a.ContainsKey("others"))foreach(string id in (System.Collections.IEnumerable)a["others"]){
        var next=entries[id];
        require(granted.Count<8&&!granted.Contains(next)&&pid(next.handle)==next.process&&title(next.handle)==next.label);
        require(next.keypad==IntPtr.Zero||calculatorChild(next.keypad,next.handle,next.keypadOwner));
        bounds(next.handle);require(SetProp(next.handle,prop,nonce));granted.Add(next);
      }
      h=w.handle;process=w.process;focus=h;entries.Clear();
      if(a.ContainsKey("monitor"))armDisplay((string)a["monitor"]);
      buttonsOnly=a.ContainsKey("named");
      if(a.ContainsKey("pinned"))foreach(string key in (System.Collections.IEnumerable)a["pinned"]){
        var target=granted.Find(item=>item.id==key);
        require(buttonsOnly&&target!=null);
        target.pinned=true;
      }
      if(buttonsOnly||indicators.Count>0)armIndicators();
      check();Show();ShowWindow(Handle,4);require(IsWindowVisible(Handle));Refresh();
      if(a.ContainsKey("hostPid")&&a.ContainsKey("hostWindow"))watchHost((int)a["hostPid"],(string)a["hostWindow"]);
      return true;
    }
    if(catalogue!=null&&(op=="inspect"||op=="see")&&!bindObservation(a))
      return new {blocked="本次已查看八个不同窗口，请开启新一轮共驾。"};
    require(h!=IntPtr.Zero);
    if(buttonsOnly&&op!="inspect"&&op!="focus"&&op!="activate")return new {blocked="仅限已指定的窗口控件。"};
    if(guide&&op!="inspect"&&op!="indicate"||!guide&&op=="indicate")
      return new {blocked="所选模式不允许此操作。"};
    if(op=="key")require((int)a["code"]!=27);
    if(sharedScreen!=null){
      verifyDisplayWindows();
      if(op=="moveWindow"||op=="resizeWindow"||op=="restore"||op=="maximize")
        return new {blocked="整屏共享期间不调整窗口布局。请改为只连接窗口。"};
    }
    if(op=="moveWindow"||op=="resizeWindow"||op=="restore"||op=="maximize")return layoutCommand(a,op);
    if(op=="inspect"||op=="indicate"||op=="activate"||controlView!=null&&(op=="focus"||op=="key"||op=="type"))
      return controlCommand(a,op);
    controlView=null;
    if(op=="see"){
      if(a.ContainsKey("window")){
        if((int)a["window"]==0)return sharedScreen==null?overview():monitorOverview();
        int index=(int)a["window"]-1;require(index>=0&&index<granted.Count);
        var next=granted[index];require(pid(next.handle)==next.process&&GetProp(next.handle,prop)==nonce);
        if(h!=next.handle){h=next.handle;process=next.process;focus=h;frame=false;pointer=new Point(-1,-1);Invalidate();}
      }
      return shot();
    }
    check();
    if(!frame||captured!=Size)return new {blocked="原截图已失效，未发送输入。请重新截图或检查控件。"};
    frame=false;
    if(op=="rightClick"||op=="doubleClick"||op=="drag"||op=="shortcut"){
      try{return gesture(a,op);}finally{discardPreview();}
    }
    if(op=="focus"&&GetForegroundWindow()!=h){
      beforeInput();SetForegroundWindow(h);Thread.Sleep(120);update();
      if(GetForegroundWindow()!=h)return new {blocked="目标窗口未取得前台，请切到该窗口后重新观察。"};
      return new {blocked="已切到目标窗口，请重新截图定位后操作。"};
    }
    if(op=="focus")return true;
    // Navigation is sent to the leased handle even when a reader is in the background.
    // Text or activating keys require the intended control to remain visible.
    bool navigation=op=="key"&&(int)a["code"]>=33&&(int)a["code"]<=40;
    if(op=="type"||op=="key"&&!navigation){
      if(GetForegroundWindow()!=h||activeChild(h)!=focus)
        return new {blocked="输入焦点已变化，请重新确认目标窗口。"};
      Rect box;require(GetClientRect(focus,out box));
      Point center=new Point(box.W/2,box.H/2);require(ClientToScreen(focus,ref center));
      IntPtr hit=WindowFromPoint(center);
      if(hit==Handle){
        Hide();
        try{hit=WindowFromPoint(center);}finally{Show();SetWindowPos(Handle,(IntPtr)(-1),0,0,0,0,0x53);Refresh();}
      }
      if(hit!=focus||GetForegroundWindow()!=h||activeChild(h)!=focus)
        return new {blocked="输入目标被遮挡或失去焦点，未发送按键；请先 focus 并重新截图。"};
    }
    if(op=="click"||op=="wheel"||op=="move"){
      try{
        verifyLayout(gestureView,true);
        var atPoint=screenPoint((int)a["x"],(int)a["y"]);
        verifyPixels(atPoint,atPoint);
        verifyLayout(gestureView,true);
        point((int)a["x"],(int)a["y"]);
        require(seenParts.ContainsKey(focus)&&seenParts[focus].enabled&&part(focus).same(seenParts[focus]));
        if(nativeButton(focus))require(!sensitiveControl.IsMatch(nativeCaption(focus)));
      }catch{
        pointer=new Point(-1,-1);Invalidate();
        return new {blocked="窗口、控件或画面已经变化，未发送输入，请重新截图定位。"};
      }finally{discardPreview();}
      var p=pointer;require(ClientToScreen(h,ref p));
      IntPtr hit=hitWithoutPointer(p);
      if(hit==IntPtr.Zero||GetAncestor(hit,2)!=h||hit!=focus){
        pointer=new Point(-1,-1);Invalidate();
        return new {blocked="目标位置被遮挡或焦点改变，未发送输入，请重新观察。"};
      }
      if(op=="move"){
        require(ScreenToClient(focus,ref p));
        post(0x200,0,(p.X&65535)|(p.Y<<16));return true;
      }
      if(op=="wheel")post(0x20a,(int)a["delta"]<<16,(p.X&65535)|(p.Y<<16));
      else{
        require(ScreenToClient(focus,ref p));
        int at=(p.X&65535)|(p.Y<<16);
        var cls=new StringBuilder(256);
        GetClassName(focus,cls,cls.Capacity);
        // Native push buttons may discard posted mouse-up if the physical cursor is elsewhere.
        if(Regex.IsMatch(cls.ToString(),@"^(Button$|WindowsForms[0-9]+\.BUTTON\.)",RegexOptions.IgnoreCase))
          post(0x00F5,0,0); // BM_CLICK uses the already checked child handle.
        else {post(0x200,0,at);postPair(0x201,1,at,0x202,0,at);}
      }
    }else if(op=="type"){
      foreach(char ch in (string)a["text"]){require(GetForegroundWindow()==h&&activeChild(h)==focus);post(0x102,(int)ch,1);}
    }else if(op=="key"){
      if(!navigation)require(GetForegroundWindow()==h&&activeChild(h)==focus);
      int code=(int)a["code"]; postPair(0x100,code,1,0x101,code,unchecked((int)0xc0000001));
    }else throw new InvalidOperationException();
    return true;
  }
  public static void Run(){
    var principal=new System.Security.Principal.WindowsPrincipal(System.Security.Principal.WindowsIdentity.GetCurrent());
    if(principal.IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator)){
      // Decline before enumeration. Return a typed diagnosis instead of a
      // dropped pipe. The caller closes the bridge after the response.
      if(Console.ReadLine()!=null){Console.WriteLine(json.Serialize(new {blocked="elevated"}));Console.ReadLine();}
      return;
    }
    try{if(!SetProcessDpiAwarenessContext((IntPtr)(-4)))SetProcessDPIAware();}catch(EntryPointNotFoundException){SetProcessDPIAware();}
    using(WindowLink w=new WindowLink()){
      try{
        w.nativeSession=true;
        var input=System.Threading.Tasks.Task.Run(()=>Console.ReadLine());
        while(!w.IsDisposed){
          if(input.IsCompleted){
            string line=input.Result;if(line==null)break;
            var request=json.Deserialize<Dictionary<string,object>>(line);
            if(!w.receive(request)){
              // A definite refusal before command dispatch. The pipe stays
              // open until the host has read it or cancelled the session.
              Console.WriteLine(json.Serialize(new {blocked="检测到键鼠接管或前台切换，已停止。本步未发送。",revoked=true,notSubmitted=true}));
              Console.ReadLine();break;
            }
            var data=w.command(request);
            Console.WriteLine(json.Serialize(data));
            input=System.Threading.Tasks.Task.Run(()=>Console.ReadLine());
          }
          if(w.grantClock.IsRunning&&w.grantClock.ElapsedMilliseconds>=w.grantLimit)break;
          if(w.displayChanged&&w.indicators.Count>0)break;
          if(w.h!=IntPtr.Zero)w.update();
          if(!w.frame||w.gestureView==null||w.gestureView.expired)w.discardPreview();
          Application.DoEvents();input.Wait(40);
        }
      }finally{w.discardPreview();w.stopDisplay();w.stopWatch();foreach(var item in w.granted)if(GetProp(item.handle,prop)==w.nonce)RemoveProp(item.handle,prop);}
    }
  }
}
`
