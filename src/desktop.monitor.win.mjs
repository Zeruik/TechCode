// Injected into WindowLink. Whole-screen *viewing* is a separate, explicit grant.
// Only a window-specific observation can establish an input frame.
export const monitorSource=String.raw`
  [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
  struct MonitorDetails {
    public int size; public Rect screen,work; public uint flags;
    [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string device;
  }
  delegate bool MonitorTest(IntPtr monitor,IntPtr dc,ref Rect box,IntPtr arg);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc,IntPtr clip,MonitorTest test,IntPtr arg);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr monitor,ref MonitorDetails info);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor,int mode,out uint x,out uint y);
  sealed class DisplayArea {
    public string id;
    public IntPtr handle;
    public bool primary;
    public Rectangle box,work;
    public uint dpiX,dpiY;
    public object describe(){
      return new {id=id,primary=primary,x=box.X,y=box.Y,width=box.Width,height=box.Height};
    }
  }
  static List<DisplayArea> displays(){
    var result=new List<DisplayArea>();
    bool complete=EnumDisplayMonitors(IntPtr.Zero,IntPtr.Zero,
      delegate(IntPtr monitor,IntPtr dc,ref Rect box,IntPtr arg){
        try{
          var info=new MonitorDetails {size=Marshal.SizeOf(typeof(MonitorDetails))};
          uint dx,dy;
          if(!GetMonitorInfo(monitor,ref info)||String.IsNullOrEmpty(info.device)||
            GetDpiForMonitor(monitor,0,out dx,out dy)!=0||dx==0||dy==0)return false;
          var area=new DisplayArea{id=info.device,handle=monitor,primary=(info.flags&1)!=0,dpiX=dx,dpiY=dy,
            box=Rectangle.FromLTRB(info.screen.L,info.screen.T,info.screen.W,info.screen.H),
            work=Rectangle.FromLTRB(info.work.L,info.work.T,info.work.W,info.work.H)};
          if(area.box.Width<=0||area.box.Height<=0||!area.box.Contains(area.work))return false;
          foreach(var previous in result)if(previous.id==area.id||previous.box.IntersectsWith(area.box))return false;
          result.Add(area);return true;
        }catch{return false;}
      },IntPtr.Zero);
    require(complete&&result.Count>0);
    return result;
  }
  static DisplayArea pickDisplay(List<DisplayArea> previous,List<DisplayArea> current,string id){
    require(!String.IsNullOrEmpty(id)&&previous!=null&&previous.Count==current.Count);
    DisplayArea chosen=null;
    foreach(var saved in previous){
      var now=current.Find(s=>s.id==saved.id);
      require(now!=null&&now.handle==saved.handle&&now.primary==saved.primary&&now.box==saved.box&&
        now.work==saved.work&&now.dpiX==saved.dpiX&&now.dpiY==saved.dpiY);
      if(saved.id==id)chosen=saved;
    }
    require(chosen!=null);return chosen;
  }
  List<DisplayArea> listedDisplays;
  DisplayArea sharedScreen;
  ScreenBorder screenBorder;
  bool displayChanged;
  protected override void WndProc(ref Message m){
    if(m.Msg==0x7e&&listedDisplays!=null)displayChanged=true; // WM_DISPLAYCHANGE
    base.WndProc(ref m);
  }
  object monitorList(){
    require(h==IntPtr.Zero&&sharedScreen==null&&Handle!=IntPtr.Zero);
    displayChanged=false;
    listedDisplays=displays();
    return listedDisplays.ConvertAll(s=>s.describe());
  }
  sealed class ScreenBorder:Form {
    protected override bool ShowWithoutActivation {get{return true;}}
    protected override CreateParams CreateParams {
      get {var p=base.CreateParams;p.ExStyle|=0x08000000|0x20|0x80;return p;}
    }
    readonly bool escape;
    readonly int number;
    bool current;
    public void Target(bool active){
      if(number==0||current==active)return;
      current=active;Invalidate();
    }
    public ScreenBorder(Rectangle area,bool escape,int number=0){
      this.number=number;
      this.escape=escape;
      ShowInTaskbar=false;FormBorderStyle=FormBorderStyle.None;AutoScaleMode=AutoScaleMode.None;
      TopMost=true;StartPosition=FormStartPosition.Manual;Bounds=area;
      BackColor=Color.Lime;TransparencyKey=Color.Lime;Opacity=.84;
      var region=new Region(new Rectangle((Width-330)/2,0,330,25));
      if(number==0){region.Union(ClientRectangle);region.Exclude(Rectangle.Inflate(ClientRectangle,-4,-4));}
      region.Union(new Rectangle((Width-330)/2,0,330,25));Region=region;
    }
    protected override void OnPaint(PaintEventArgs e){
      if(number==0)using(var edge=new Pen(Color.Crimson,4))e.Graphics.DrawRectangle(edge,1,1,Width-3,Height-3);
      stopBadge(e.Graphics,Width,number==0?"正在使用您的电脑":("屏 "+number+(current?" · 正在使用您的电脑":" · 已连接")),escape);
    }
  }
  void armDisplay(string id){
    require(!displayChanged&&h!=IntPtr.Zero&&granted.Count>0);
    var area=pickDisplay(listedDisplays,displays(),id);
    require(area.work.Width>=340&&area.work.Height>=100&&area.box.Width<=8192&&area.box.Height<=8192&&
      (long)area.box.Width*area.box.Height<=35000000);
    foreach(var w in granted)require(area.box.Contains(bounds(w.handle)));
    screenBorder=new ScreenBorder(area.work,escape);
    screenBorder.Show();ShowWindow(screenBorder.Handle,4);screenBorder.Refresh();
    sharedScreen=area;
    verifyDisplayWindows();
  }
  readonly Dictionary<string,ScreenBorder> indicators=new Dictionary<string,ScreenBorder>();
  void markDesktop(bool esc){
    require(h==IntPtr.Zero&&indicators.Count==0&&listedDisplays!=null&&!displayChanged);
    var current=displays();
    foreach(var screen in listedDisplays){
      var area=pickDisplay(listedDisplays,current,screen.id);
      var edge=new ScreenBorder(area.work,esc,listedDisplays.IndexOf(screen)+1);
      indicators.Add(area.id,edge);
      edge.Show();ShowWindow(edge.Handle,4);edge.Refresh();
      require(IsWindowVisible(edge.Handle)&&edge.Bounds==area.work);
    }
  }
  void armIndicators(){
    var current=displays();
    foreach(var w in granted){
      var area=pickDisplay(listedDisplays,current,w.monitor);
      require(!displayChanged&&area.box.Contains(bounds(w.handle)));
      if(indicators.ContainsKey(w.monitor))continue;
      var edge=new ScreenBorder(area.work,escape,listedDisplays.FindIndex(s=>s.id==area.id)+1);
      indicators.Add(w.monitor,edge);
      edge.Show();ShowWindow(edge.Handle,4);edge.Refresh();
    }
  }
  // Follow a leased window, never another window with the same title.
  // A partial crossing is not a display disconnect. Suspend input until the
  // complete client is back inside one indicated, unchanged display.
  bool verifyIndicator(Rectangle client){
    if(indicators.Count==0)return true;
    var target=granted.Find(w=>w.handle==h);
    require(!displayChanged&&target!=null);
    var area=listedDisplays.Find(a=>a.id==target.monitor);
    if(area==null||!area.box.Contains(client)){
      // A request for a particular monitor must never follow a drifting
      // target onto a different one, even if both have an indicator.
      area=target.pinned?null:listedDisplays.Find(a=>a.box.Contains(client)&&indicators.ContainsKey(a.id));
      if(area==null){
        foreach(var edge in indicators.Values)edge.Target(false);
        return false;
      }
      pickDisplay(listedDisplays,displays(),area.id);
      target.monitor=area.id;
    }
    var active=indicators[target.monitor];
    foreach(var pair in indicators)pair.Value.Target(pair.Key==target.monitor);
    require(IsWindowVisible(active.Handle)&&active.Bounds==area.work);
    return true;
  }
  void stopDisplay(){
    if(screenBorder!=null)screenBorder.Dispose();
    foreach(var edge in indicators.Values)edge.Dispose();
    indicators.Clear();
  }
  void ensureDisplay(){
    require(!displayChanged&&screenBorder!=null&&!screenBorder.IsDisposed&&
      IsWindowVisible(screenBorder.Handle)&&screenBorder.Bounds==sharedScreen.work);
    pickDisplay(listedDisplays,displays(),sharedScreen.id);
  }
  List<Rectangle> verifyDisplayWindows(){
    require(sharedScreen!=null&&granted.Count>0);
    var boxes=new List<Rectangle>();
    foreach(var w in granted){
      require(pid(w.handle)==w.process&&GetProp(w.handle,prop)==nonce);
      boxes.Add(bounds(w.handle));
    }
    return boxes;
  }
  static readonly Regex protectedScreenItem=new Regex(
    @"(?i)credential|pass(word|wd|key)|keepass|bitwarden|1password|authenticator|log.?in|sign.?in|captcha|登录|密码|验证码|Windows 安全|Windows Security|^logonui$|^consent$|^lockapp$");
  static bool canViewScreen(Rectangle area){
    if(GetForegroundWindow()==IntPtr.Zero)return false;
    bool allowed=true;
    bool complete=EnumWindows(delegate(IntPtr window,IntPtr arg){
      try{
        if(!IsWindowVisible(window)||IsIconic(window))return true;
        int cloak;Rect r;uint affinity;
        if(DwmGetWindowAttribute(window,14,out cloak,4)==0&&cloak!=0)return true;
        if(!GetWindowRect(window,out r))return false;
        if(!area.IntersectsWith(Rectangle.FromLTRB(r.L,r.T,r.W,r.H)))return true;
        if((GetWindowDisplayAffinity(window,out affinity)&&affinity!=0)||protectedScreenItem.IsMatch(title(window)))return false;
        using(Process app=Process.GetProcessById(pid(window)))if(protectedScreenItem.IsMatch(app.ProcessName))return false;
        EnumChildWindows(window,delegate(IntPtr child,IntPtr ignored){
          if(IsWindowVisible(child)&&(GetWindowLong(child,-16)&32)!=0&&
            windowClass(child).IndexOf("edit",StringComparison.OrdinalIgnoreCase)>=0)allowed=false;
          return allowed;
        },IntPtr.Zero);
        return allowed;
      }catch{allowed=false;return false;}
    },IntPtr.Zero);
    return complete&&allowed;
  }
  static object screenJpeg(Bitmap image,DisplayArea area,List<object> windows){
    require(image.Size==area.box.Size);
    double scale=Math.Min(1.0,1280.0/Math.Max(image.Width,image.Height));
    int width=Math.Max(1,(int)(image.Width*scale)),height=Math.Max(1,(int)(image.Height*scale));
    using(var thumb=new Bitmap(image,width,height))
    using(var stream=new MemoryStream()){
      thumb.Save(stream,ImageFormat.Jpeg);require(stream.Length<=1900000);
      return new {width=width,height=height,monitor=area.id,screen=area.describe(),windows=windows,
        jpeg=Convert.ToBase64String(stream.ToArray())};
    }
  }
  object monitorOverview(){
    frame=false;controlView=null;gestureView=null;validating=null;lastLayout=null;
    pointer=new Point(-1,-1);Refresh();
    var blocked=new {blocked="所选显示器可能含登录、密码或受保护的窗口，请先移开再试。"};
    var before=verifyDisplayWindows();
    var area=sharedScreen.box;
    if(!canViewScreen(area))return blocked;
    using(var image=new Bitmap(area.Width,area.Height,PixelFormat.Format24bppRgb)){
      ensureDisplay();
      using(var graphics=Graphics.FromImage(image))
        graphics.CopyFromScreen(area.Location,Point.Empty,area.Size,CopyPixelOperation.SourceCopy);
      var after=verifyDisplayWindows();
      if(!canViewScreen(area))return blocked;
      var items=new List<object>();
      for(int i=0;i<granted.Count;i++){
        var r=after[i];
        if(r!=before[i])return new {blocked="目标窗口位置已变化，请重新查看。"};
        var target=granted[i].handle;
        var center=new Point(r.Left+r.Width/2,r.Top+r.Height/2);
        items.Add(new {window=i+1,x=r.Left,y=r.Top,width=r.Width,height=r.Height,monitor=sharedScreen.id,
          visible=GetAncestor(WindowFromPoint(center),2)==target,foreground=GetForegroundWindow()==target});
      }
      object result=screenJpeg(image,sharedScreen,items);
      ensureDisplay();return result;
    }
  }
`
