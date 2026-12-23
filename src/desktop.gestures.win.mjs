// Compiled into the existing per-lease WindowLink. No global keyboard state,
// cursor positioning or input injection. All messages name the checked HWND.
export const gestureSource=String.raw`
  [DllImport("user32.dll")] static extern IntPtr GetMenu(IntPtr hwnd);
  [DllImport("user32.dll")] static extern int GetMenuItemCount(IntPtr menu);
  [DllImport("user32.dll")] static extern IntPtr GetSubMenu(IntPtr menu,int index);
  [DllImport("user32.dll")] static extern uint GetMenuItemID(IntPtr menu,int index);
  [DllImport("user32.dll")] static extern uint GetMenuState(IntPtr menu,uint index,uint flags);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetMenuString(IntPtr menu,uint index,StringBuilder text,int length,uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetNextDlgTabItem(IntPtr root,IntPtr current,bool previous);
  ControlView gestureView;
  string observedCaption;
  Stopwatch gestureClock;
  class Part {
    public Rectangle box;
    public string cls;
    public int id;
    public bool enabled;
    public bool same(Part other){
      return box==other.box&&cls==other.cls&&id==other.id&&enabled==other.enabled;
    }
  }
  Dictionary<IntPtr,Part> seenParts;
  Part part(IntPtr hwnd){
    require(insideWindow(hwnd,h,process));
    return new Part{box=childBounds(hwnd),cls=windowClass(hwnd),id=GetWindowLong(hwnd,-12),enabled=IsWindowEnabled(hwnd)};
  }
  Dictionary<IntPtr,Part> layoutParts(){
    var parts=new Dictionary<IntPtr,Part>();
    parts.Add(h,part(h));
    bool complete=true;
    EnumChildWindows(h,delegate(IntPtr child,IntPtr unused){
      try{
        if(!IsWindowVisible(child))return true;
        if(parts.Count>256||pid(child)!=process){complete=false;return false;}
        parts.Add(child,part(child));return true;
      }catch{complete=false;return false;}
    },IntPtr.Zero);
    require(complete);return parts;
  }
  void recordGestureView(){
    gestureView=null;seenParts=null;observedCaption=null;
    // A background reader can still be viewed. Only a stable host or target
    // foreground is eligible for one pixel action. Gestures require the latter.
    var initial=GetForegroundWindow();
    if(initial!=h&&!isHost(initial))return;
    try{
      var v=new ControlView{window=h,front=initial==h,initial=initial,host=initial!=h,hostWindow=initial==h?IntPtr.Zero:initial,client=Bounds,keyboard=activeChild(h)};
      observedCaption=title(h);
      var parts=layoutParts();
      require(matchesView(v,Bounds));
      gestureView=v;seenParts=parts;validating=v;
    }catch{gestureView=null;}
  }
  void verifyLayout(ControlView v,bool permitHost=false){
    check();require(v!=null&&(v.front||permitHost&&v.host)&&matchesView(v,Bounds)&&title(h)==observedCaption);
    var latest=layoutParts();require(latest.Count==seenParts.Count);
    foreach(var pair in latest)require(seenParts.ContainsKey(pair.Key)&&pair.Value.same(seenParts[pair.Key]));
  }
  Point screenPoint(int x,int y){
    require(x>=0&&x<display.Width&&y>=0&&y<display.Height);
    return new Point(Left+x*Width/display.Width,Top+y*Height/display.Height);
  }
  static Point interpolate(Point start,Point end,int i,int n){
    return new Point(start.X+(end.X-start.X)*i/n,start.Y+(end.Y-start.Y)*i/n);
  }
  void clearPath(IntPtr child,Point start,Point end){
    // Test every pixel of the path, including thin overlays that lie between
    // the interpolated move events. Remove only our own overlay if it blocks.
    int n=Math.Max(Math.Abs(end.X-start.X),Math.Abs(end.Y-start.Y));
    bool hidden=false;
    try{
      for(int i=1;i<=n;i++){
        var p=interpolate(start,end,i,n);
        var hit=WindowFromPoint(p);
        if(hit==Handle&&!hidden){Hide();hidden=true;hit=WindowFromPoint(p);}
        require(hit==child&&gestureClock.ElapsedMilliseconds<1900);
      }
    }finally{
      if(hidden){Show();SetWindowPos(Handle,(IntPtr)(-1),0,0,0,0,0x53);Refresh();}
    }
  }
  IntPtr hitWithoutPointer(Point p){
    var hit=WindowFromPoint(p);
    if(hit!=Handle)return hit;
    Hide();
    try{return WindowFromPoint(p);}
    finally{Show();SetWindowPos(Handle,(IntPtr)(-1),0,0,0,0,0x53);Refresh();}
  }
  void showPoint(Point p){
    drawPointer(new Point(p.X-Left,p.Y-Top));
  }
  IntPtr targetAt(Point p){
    require(Bounds.Contains(p)&&Screen.FromPoint(p).Bounds.Contains(p));
    var hit=hitWithoutPointer(p);
    require(hit!=IntPtr.Zero&&seenParts.ContainsKey(hit)&&seenParts[hit].enabled&&insideWindow(hit,h,process));
    var at=h;
    for(int depth=0;depth<24;depth++){
      var local=p;require(ScreenToClient(at,ref local));
      var child=ChildWindowFromPointEx(at,local,7);
      if(child==at)break;
      require(insideWindow(child,h,process)&&IsWindowEnabled(child));at=child;
    }
    require(at==hit);
    return hit;
  }
  static IntPtr buttonPoint(IntPtr target,Point p){
    Rect r;require(ScreenToClient(target,ref p));require(GetClientRect(target,out r));
    require(p.X>=0&&p.Y>=0&&p.X<r.W&&p.Y<r.H&&p.X<32768&&p.Y<32768);
    return new IntPtr(p.X|(p.Y<<16));
  }
  void verifyGesture(ControlView v,IntPtr child,Point p,bool down,ref IntPtr keyboard){
    Application.DoEvents();
    require(gestureClock.ElapsedMilliseconds<1900&&!v.expired&&!v.changed&&v.age.ElapsedMilliseconds<60000&&v.window==h&&v.client==bounds(h));
    require(GetProp(h,prop)==nonce&&pid(h)==process&&GetForegroundWindow()==h&&part(child).same(seenParts[child]));
    require(hitWithoutPointer(p)==child);
    GuiInfo gui=new GuiInfo();gui.size=Marshal.SizeOf(gui);
    int owner;int thread=GetWindowThreadProcessId(h,out owner);
    require(thread!=0&&owner==process&&GetGUIThreadInfo(thread,ref gui)&&gui.active==h);
    require(gui.menu==IntPtr.Zero&&gui.move==IntPtr.Zero&&(gui.capture==IntPtr.Zero||down&&gui.capture==child));
    // A mouse press can move focus into its own control, nowhere else.
    if(down&&gui.focused==child)keyboard=child;
    require(gui.focused==keyboard&&GetForegroundWindow()==h);
  }
  IntPtr directed(IntPtr child,uint msg,IntPtr a,IntPtr b){
    IntPtr result;
    beforeInput();
    require(SendMessageTimeout(child,msg,a,b,35,150,out result)!=IntPtr.Zero);
    return result;
  }
  // Read only explicit, enabled Win32 menu shortcuts. Labels and menu entries
  // never leave this helper. A command ID alone cannot authorize an operation.
  static void findShortcut(IntPtr menu,string combo,string label,int level,ref int available,ref int commandId){
    require(level<=5);
    int count=GetMenuItemCount(menu);
    require(count>=0&&count<=available);available-=count;
    for(int i=0;i<count;i++){
      if((GetMenuState(menu,(uint)i,0x400)&(1|2|0x100|0x800))!=0)continue;
      var sub=GetSubMenu(menu,i);
      if(sub!=IntPtr.Zero){findShortcut(sub,combo,label,level+1,ref available,ref commandId);continue;}
      StringBuilder s=new StringBuilder(128);
      int n=GetMenuString(menu,(uint)i,s,s.Capacity,0x400);
      if(n<=0||n>=127)continue;
      string[] parts=s.ToString().Split('\t');
      if(parts.Length!=2||!String.Equals(parts[1].Replace(" ",""),combo,StringComparison.OrdinalIgnoreCase))continue;
      string name=Regex.Replace(parts[0].Replace("&",""),@"[\s.…]|\([A-Za-z]\)","");
      if(!Regex.IsMatch(name,"^(?:"+label+")$",RegexOptions.IgnoreCase))continue;
      uint id=GetMenuItemID(menu,i);require(id>0&&id<65536&&commandId==0);
      commandId=(int)id;
    }
  }
  object shortcut(Dictionary<string,object> a,ControlView v,ref bool sent){
    int code=(int)a["code"];string modifier=(string)a["modifier"];
    bool ctrl=modifier=="ctrl",redo=ctrl&&code==89||modifier=="ctrlShift"&&code==90;
    bool previous=modifier=="shift"&&code==9;
    require(previous||redo||ctrl&&(code==65||code==67||code==70||code==83||code==90));
    IntPtr child=v.keyboard;
    require(child!=IntPtr.Zero&&seenParts.ContainsKey(child)&&seenParts[child].enabled);
    Rect box;require(GetClientRect(child,out box));
    Point center=new Point(box.W/2,box.H/2);require(ClientToScreen(child,ref center));
    IntPtr receiver=child,w=IntPtr.Zero,l=IntPtr.Zero;
    uint msg=0;
    bool text=nativeText(child),rich=windowClass(child).IndexOf("RichEdit",StringComparison.OrdinalIgnoreCase)>=0;
    if(text)require((GetWindowLong(child,-16)&32)==0);
    if(previous){
      receiver=h;msg=0x28;w=GetNextDlgTabItem(h,child,true);l=new IntPtr(1);
      require(w!=IntPtr.Zero&&w!=child&&seenParts.ContainsKey(w)&&part(w).same(seenParts[w])&&IsWindowEnabled(w));
    }else if(text&&ctrl&&code==65){msg=0xB1;l=new IntPtr(-1);} // EM_SETSEL
    else if(text&&ctrl&&code==67)msg=0x301; // WM_COPY. Host requires specific confirmation.
    else if(text&&ctrl&&code==90)msg=0xC7;  // EM_UNDO
    else if(text&&rich&&redo)msg=0x454;    // EM_REDO
    else{
      string label=code==65?"SelectAll|全选":code==67?"Copy|复制":code==70?"Find|查找":code==83?"Save|保存":redo?"Redo|重做":"Undo|撤销";
      string combo=(modifier=="ctrlShift"?"Ctrl+Shift+":"Ctrl+")+(char)code;
      int remaining=256,id=0;
      IntPtr menu=GetMenu(h);
      if(menu!=IntPtr.Zero)findShortcut(menu,combo,label,0,ref remaining,ref id);
      if(id==0||menu!=GetMenu(h))return new {blocked="窗口未提供可验证的原生菜单快捷键，未发送输入。请检查控件或手动操作。"};
      receiver=h;msg=0x111;w=new IntPtr(0x10000|id);
    }
    IntPtr keyboard=child;
    verifyLayout(v);verifyGesture(v,child,center,false,ref keyboard);
    require(activeChild(h)==child&&GetForegroundWindow()==h);
    sent=true;
    var result=directed(receiver,msg,w,l);
    if(previous&&activeChild(h)!=w)return new {blocked="未能确认焦点移到上一控件，请重新观察。"};
    if((msg==0xC7||msg==0x454)&&result==IntPtr.Zero)return new {blocked="当前控件没有可撤销或重做的操作。"};
    return true;
  }
  object gesture(Dictionary<string,object> a,string op){
    var v=gestureView;gestureView=null;
    gestureClock=Stopwatch.StartNew();
    IntPtr child=IntPtr.Zero;
    bool sent=false,held=false,releasing=false;
    bool right=op=="rightClick";
    uint up=right?0x205u:0x202u;
    try{
      verifyLayout(v);
      if(op=="shortcut")return shortcut(a,v,ref sent);
      bool drag=op=="drag";
      Point start=screenPoint((int)a["x"],(int)a["y"]);
      Point end=drag?screenPoint((int)a["toX"],(int)a["toY"]):start;
      int distance=Math.Max(Math.Abs(end.X-start.X),Math.Abs(end.Y-start.Y));
      if(drag)require(distance>=Math.Max(SystemInformation.DragSize.Width,SystemInformation.DragSize.Height));
      verifyPixels(start,end);
      child=targetAt(start);
      require(targetAt(end)==child);
      if(nativeButton(child))require(right&&!sensitiveControl.IsMatch(nativeCaption(child)));
      // Reject an obstructed path before *any* mouse message, then check each
      // delivered sample again. A drag never changes its recipient.
      int steps=drag?Math.Max(3,Math.Min(26,distance/10)):0;
      if(drag){
        clearPath(child,start,end);
        for(int i=1;i<steps;i++)require(targetAt(interpolate(start,end,i,steps))==child);
      }
      IntPtr keyboard=v.keyboard;
      showPoint(start);
      verifyLayout(v);verifyGesture(v,child,start,false,ref keyboard);
      focus=child;
      var pos=buttonPoint(child,start);
      sent=true;
      directed(child,0x200,IntPtr.Zero,pos);
      int count=op=="doubleClick"?2:1;
      for(int i=0;i<count;i++){
        verifyGesture(v,child,start,false,ref keyboard);
        held=true;
        directed(child,right?0x204u:i==0?0x201u:0x203u,new IntPtr(right?2:1),pos);
        Point prior=start;
        for(int j=1;j<=steps;j++){
          var p=interpolate(start,end,j,steps);
          clearPath(child,prior,p);
          verifyGesture(v,child,p,true,ref keyboard);showPoint(p);
          directed(child,0x200,new IntPtr(1),buttonPoint(child,p));
          prior=p;
          Thread.Sleep(6);
        }
        verifyGesture(v,child,end,true,ref keyboard);
        IntPtr last=buttonPoint(child,end);
        releasing=true;
        directed(child,up,IntPtr.Zero,last);
        held=false;releasing=false;
      }
      return true;
    }catch{
      if(sent)return new {blocked="输入已尝试，结果未确认。请重新观察，勿自动重试。"};
      return new {blocked="窗口、输入焦点或路径不可用，未发送操作。请将目标置于前台并重新截图。"};
    }finally{
      // Cancel an interrupted press only on its original, still-leased HWND.
      // Never release on another target or at a stale in-bounds position.
      if(held&&GetProp(h,prop)==nonce&&pid(h)==process&&pid(child)==process&&GetAncestor(child,2)==h&&
        windowClass(child)==seenParts[child].cls&&GetWindowLong(child,-12)==seenParts[child].id){
        PostMessage(child,0x1F,IntPtr.Zero,IntPtr.Zero);
        // Never duplicate an up that may already have opened a modal menu.
        if(!releasing)PostMessage(child,up,IntPtr.Zero,new IntPtr(-1));
      }
      if(validating==v)validating=null;
      seenParts=null;observedCaption=null;
    }
  }
`
