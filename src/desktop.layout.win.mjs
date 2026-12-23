// Injected into WindowLink. Coordinates are outer window rectangles in virtual
// desktop pixels, independent of the JPEG scale and client-relative input.
export const layoutSource=String.raw`
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr hwnd,ref Placement placement);
  [DllImport("dwmapi.dll",EntryPoint="DwmGetWindowAttribute")]
  static extern int LayoutFrame(IntPtr hwnd,int attr,out Rect rect,int length);
  [StructLayout(LayoutKind.Sequential)] struct Placement {
    public int size,flags,show;
    public Point minimum,maximum;
    public Rect normal;
  }
  class LayoutObservation {
    public IntPtr window;
    public Rectangle outer,client;
    public bool maximized;
    public string monitor;
    public Stopwatch age=Stopwatch.StartNew();
    public object report(){
      return new {left=outer.Left,top=outer.Top,width=outer.Width,height=outer.Height,maximized=maximized,monitor=monitor};
    }
  }
  LayoutObservation lastLayout;
  LayoutObservation readLayout(){
    return new LayoutObservation{window=h,outer=childBounds(h),client=Bounds,maximized=IsZoomed(h),
      monitor=Screen.FromHandle(h).DeviceName};
  }
  object layoutInfo(){
    lastLayout=readLayout();
    return lastLayout.report();
  }
  // WindowLink follows the leased client rectangle in update(). A move away
  // and back during an approval must not resurrect a stale observation.
  protected override void OnLocationChanged(EventArgs e){
    lastLayout=null;base.OnLocationChanged(e);
  }
  protected override void OnSizeChanged(EventArgs e){
    lastLayout=null;base.OnSizeChanged(e);
  }
  bool layoutCurrent(LayoutObservation seen){
    var active=GetForegroundWindow();
    return seen!=null&&seen.window==h&&seen.age.ElapsedMilliseconds<60000&&
      (active==h||isHost(active))&&pid(h)==process&&GetProp(h,prop)==nonce&&
      GetAncestor(h,3)==h&&seen.maximized==IsZoomed(h)&&seen.outer==childBounds(h)&&
      seen.client==bounds(h)&&seen.monitor==Screen.FromHandle(h).DeviceName;
  }
  bool layoutFits(Rectangle next,Rectangle before){
    // GetWindowRect may include invisible resize borders. Only discount a
    // measured border, never arbitrary off-screen content or the taskbar.
    Rect visible;
    if(LayoutFrame(h,9,out visible,Marshal.SizeOf(typeof(Rect)))==0){
      int l=visible.L-before.Left,t=visible.T-before.Top,r=before.Right-visible.W,b=before.Bottom-visible.H;
      if(l>=0&&t>=0&&r>=0&&b>=0&&l<=32&&t<=32&&r<=32&&b<=32)
        next=Rectangle.FromLTRB(next.Left+l,next.Top+t,next.Right-r,next.Bottom-b);
    }
    foreach(var s in Screen.AllScreens)if(s.WorkingArea.Contains(next))return true;
    return false;
  }
  bool restorable(){
    var placement=new Placement();placement.size=Marshal.SizeOf(placement);
    if(!GetWindowPlacement(h,ref placement))return false;
    var r=placement.normal;
    var normal=Rectangle.FromLTRB(r.L,r.T,r.W,r.H);
    if(normal.Width<100||normal.Height<80||normal.Width>8192||normal.Height>8192||
      normal.Width*normal.Height>18000000)return false;
    // WINDOWPLACEMENT for a normal top-level window uses workspace coordinates.
    // Require a reachable title area even if the display arrangement changed.
    foreach(var s in Screen.AllScreens){
      var work=s.WorkingArea;
      var titleBar=new Rectangle(normal.Left+work.Left-s.Bounds.Left,normal.Top+work.Top-s.Bounds.Top,normal.Width,36);
      var reachable=Rectangle.Intersect(work,titleBar);
      if(reachable.Width>=100&&reachable.Height>=18)return true;
    }
    return false;
  }
  object layoutCommand(Dictionary<string,object> a,string op){
    var seen=lastLayout;
    var view=controlView;
    bool fromFrame=frame&&captured==Size;
    frame=false;controlView=null;pointer=new Point(-1,-1);focus=h;Invalidate();
    bool sent=false;
    try{
      check();
      var observed=(Dictionary<string,object>)a["observed"];
      if(lastLayout==null||!layoutCurrent(seen)||(!fromFrame&&(view==null||!matchesView(view,Bounds,true)))||
        (int)observed["left"]!=seen.outer.Left||(int)observed["top"]!=seen.outer.Top||
        (int)observed["width"]!=seen.outer.Width||(int)observed["height"]!=seen.outer.Height)
        return new {blocked="目标位置、焦点或窗口状态已变化。请重新检查窗口再操作。"};
      int style=GetWindowLong(h,-16),extended=GetWindowLong(h,-20);
      // A packaged Calculator can have WS_POPUP even on its actual resizable
      // desktop frame. Only a move of that precise verified root is exempt.
      var selected=granted.Find(w=>w.handle==h);
      bool calcMove=op=="moveWindow"&&selected!=null&&calculatorChild(selected.keypad,h,selected.keypadOwner)
        &&windowClass(h)=="ApplicationFrameWindow"&&GetAncestor(h,3)==h;
      if((style&0x00C40000)!=0x00C40000||(style&0x40000000)!=0||(style&Int32.MinValue)!=0&&!calcMove||(extended&0x08000080)!=0)
        return new {blocked="只支持可调整大小的普通顶层窗口，未调整。"};
      var before=seen.outer;
      bool moving=op=="moveWindow",sizing=op=="resizeWindow",maximize=op=="maximize";
      if(moving||sizing){
        if(seen.maximized)return new {blocked="窗口已最大化，请先还原，再重新观察。"};
        var next=before;
        if(moving){
          int dx=(int)a["dx"],dy=(int)a["dy"];
          require(dx>=-16384&&dx<=16384&&dy>=-16384&&dy<=16384&&(dx!=0||dy!=0));
          next.X=checked(before.Left+dx);next.Y=checked(before.Top+dy);
        }else{
          int width=(int)a["width"],height=(int)a["height"];
          if(width<100+before.Width-seen.client.Width||height<80+before.Height-seen.client.Height||
            width>8192||height>8192||width*height>18000000)
            return new {blocked="请求尺寸超出可用范围，请给客户区至少保留 100 × 80 像素。"};
          next.Size=new Size(width,height);
        }
        if(next==before)return seen.report();
        if(!layoutFits(next,before))return new {blocked="目标范围超出显示器工作区，请减小移动距离或窗口尺寸。"};
        check();require(lastLayout==seen&&layoutCurrent(seen));
        // No activation, owner/Z-order changes, async work or sibling windows.
        uint flags=0x0004|0x0010|0x0200|(moving?0x0001u:0x0002u);
        sent=true;
        beforeInput();
        require(SetWindowPos(h,IntPtr.Zero,next.Left,next.Top,next.Width,next.Height,flags));
      }else{
        require(maximize||op=="restore");
        if(seen.maximized==maximize)return seen.report();
        if(maximize&&(style&0x00010000)==0)return new {blocked="目标窗口不支持最大化。"};
        if(!maximize&&!restorable())return new {blocked="原窗口位置不可用，请手动还原到可见区域。"};
        check();require(lastLayout==seen&&layoutCurrent(seen));
        IntPtr result;
        sent=true;
        // Address one leased HWND. No global shortcut, focus call or posted retry.
        beforeInput();
        require(SendMessageTimeout(h,0x0112,(IntPtr)(maximize?0xF030:0xF120),IntPtr.Zero,0x23,800,out result)!=IntPtr.Zero);
      }
      // Mixed-DPI apps and min/max constraints can change the requested bounds.
      // Wait for the target to settle and report the measured rectangle only.
      var clock=Stopwatch.StartNew();
      var previous=before;
      int stable=0;
      while(clock.ElapsedMilliseconds<700){
        settle(35);check();
        var actual=readLayout();
        bool changed=moving?actual.outer.Location!=before.Location:sizing?actual.outer.Size!=before.Size:actual.maximized==maximize;
        stable=changed&&actual.outer==previous?stable+1:0;
        if(stable>=2)return actual.report();
        previous=actual.outer;
      }
      return new {blocked="未确认目标窗口接受了调整，请重新检查实际位置和大小，勿重复发送。"};
    }catch{
      if(sent)return new {blocked="已请求调整，但无法确认实际结果。请重新检查窗口，勿重复发送。"};
      return new {blocked="窗口已变化、未授权或参数无效。请重新观察。"};
    }finally{lastLayout=null;}
  }
`
