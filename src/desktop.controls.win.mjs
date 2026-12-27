// Interpolated into WindowLink. Keep UI Automation on a read-only MTA worker.
// Stalled providers never dispatch input, even if their scan completes later.
export const controlSource=String.raw`
  [StructLayout(LayoutKind.Sequential)] struct GuiInfo {
    public int size,flags; public IntPtr active,focused,capture,menu,move,caret; public Rect caretBounds;
  }
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(int thread,ref GuiInfo info);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr target,out Rect rect);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr target,uint msg,IntPtr a,IntPtr b,uint flags,uint ms,out IntPtr result);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr target,uint msg,IntPtr a,StringBuilder b,uint flags,uint ms,out IntPtr result);
  [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr target,uint kind,ref Guid iid,[MarshalAs(UnmanagedType.Interface)] out Accessibility.IAccessible access);
  delegate void ForegroundChange(IntPtr hook,uint kind,IntPtr hwnd,int obj,int child,uint thread,uint stamp);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint first,uint last,IntPtr module,ForegroundChange proc,uint processId,uint thread,uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
  IntPtr host,lastNamed;
  int hostProcess;
  IntPtr hook;
  ForegroundChange onForeground;
  ControlView validating;
  // Track only foreground HWND transitions while an approval can be pending.
  // No window text, input events, or other windows' UIA trees are requested.
  void watchHost(int hostPid,string windowId){
    if(hostPid<=0||hostPid==process||hostPid==Process.GetCurrentProcess().Id)return;
    try{
      host=new IntPtr(unchecked((int)UInt32.Parse(windowId)));
      require(host!=IntPtr.Zero&&pid(host)==hostPid&&GetAncestor(host,2)==host);
      hostProcess=hostPid;
      onForeground=delegate(IntPtr unused,uint kind,IntPtr hwnd,int obj,int child,uint thread,uint stamp){
        // The nonactivating pointer overlay is never an input destination.
        if(IsHandleCreated&&hwnd==Handle)return;
        if(lastNamed!=IntPtr.Zero&&lastNamed!=hwnd)lastNamed=IntPtr.Zero;
        if(controlView!=null&&unchecked((int)(stamp-controlView.created))>=0)observe(controlView,hwnd);
        if(validating!=null&&unchecked((int)(stamp-validating.created))>=0)observe(validating,hwnd);
      };
      hook=SetWinEventHook(3,3,IntPtr.Zero,onForeground,0,0,0);
      // A second explicitly named window may already own the foreground
      // at arm time. An intervening switch invalidates this anchor.
      var initial=GetForegroundWindow();
      if(buttonsOnly&&hook!=IntPtr.Zero&&granted.Exists(w=>w.handle==initial))lastNamed=initial;
    }catch{stopWatch();}
  }
  void stopWatch(){
    if(hook!=IntPtr.Zero){UnhookWinEvent(hook);hook=IntPtr.Zero;}
    host=IntPtr.Zero;hostProcess=0;
  }
  bool isHost(IntPtr hwnd){
    try{return hook!=IntPtr.Zero&&hwnd!=IntPtr.Zero&&hwnd==host&&pid(hwnd)==hostProcess&&IsWindowVisible(host)&&!IsIconic(host);}
    catch{return false;}
  }
  bool namedAnchor(IntPtr current){
    if(!buttonsOnly||hook==IntPtr.Zero||current==IntPtr.Zero||current==h||current!=lastNamed)return false;
    var previous=granted.Find(w=>w.handle==current);
    return previous!=null&&GetProp(current,prop)==nonce&&pid(current)==previous.process&&
      IsWindowVisible(current)&&!IsIconic(current)&&IsWindowEnabled(current)&&
      (previous.keypad==IntPtr.Zero||calculatorChild(previous.keypad,current,previous.keypadOwner));
  }
  void observe(ControlView v,IntPtr current){
    if(v.expired||current==v.initial)return;
    v.changed=true;
    if(v.peer||hook==IntPtr.Zero||(!v.front&&!v.host)){v.expired=true;return;}
    if(current==v.window)return;
    if(!isHost(current)||(v.hostWindow!=IntPtr.Zero&&v.hostWindow!=current)){v.expired=true;return;}
    v.hostWindow=current;
  }
  static IntPtr activeChild(IntPtr root){
    int id;var thread=GetWindowThreadProcessId(root,out id);
    GuiInfo info=new GuiInfo();info.size=Marshal.SizeOf(info);
    if(thread==0||!GetGUIThreadInfo(thread,ref info)||info.capture!=IntPtr.Zero||info.menu!=IntPtr.Zero||info.move!=IntPtr.Zero)return IntPtr.Zero;
    return info.focused;
  }
  static readonly Regex sensitiveControl=new Regex(@"(?i)登录|登入|退出登录|密码|口令|令牌|验证|身份|密钥|私钥|授权|转账|付款|支付|验证码|银行卡|删除|重置|格式化|购买|下单|注销|发布|提交订单|pass(word|code|wd|key)|authenticat|credential|captcha|sign.?in|log.?in|access.?key|api.?key|private.?key|bearer|secret|token|\b(otp|pin|pay|delete|purchase|checkout)\b|@|[A-Za-z0-9_-]{28,}|\d{6,}|[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]");
  const int maxControls=36;
  class Target {
    public string role,name,identity;
    public IntPtr child;
    public Rectangle box,outer;
    public bool enabled,keyboard,direct;
    public int keypadOwner;
    public string before;
    public bool? check,selected;
    public Point center {get{return new Point(box.Left+box.Width/2,box.Top+box.Height/2);}}
    public bool sameObject(Target b,bool allowFocusChange){
      return b.enabled&&enabled&&b.child==child&&b.identity==identity&&b.role==role&&
        b.name==name&&b.keypadOwner==keypadOwner&&b.before==before&&b.direct==direct&&b.check==check&&b.selected==selected&&(allowFocusChange||b.keyboard==keyboard);
    }
    public bool same(Target b,bool allowFocusChange){
      return sameObject(b,allowFocusChange)&&b.box==box&&b.outer==outer;
    }
  }
  class ControlView {
    public IntPtr window,keyboard,initial,hostWindow;
    public uint created=unchecked((uint)Environment.TickCount);
    public bool front,host,peer,expired,changed,partial;
    public Rectangle client;
    public Stopwatch age=Stopwatch.StartNew();
    public Dictionary<int,Target> items=new Dictionary<int,Target>();
  }
  int nextRef;
  ControlView controlView;
  System.Threading.Tasks.Task<Scan> pendingScan;
  System.Threading.Tasks.Task<bool> pendingHit;
  bool matchesView(ControlView v,Rectangle box,bool allowHost=false){
    IntPtr current=GetForegroundWindow();
    observe(v,current);
    return !v.expired&&v.window==h&&v.client==box&&v.age.ElapsedMilliseconds<60000&&
      (!v.changed||allowHost)&&(!v.host||isHost(v.hostWindow))&&(!v.peer||!v.changed&&namedAnchor(current))&&
      (current!=h||v.changed&&allowHost||activeChild(h)==v.keyboard);
  }
  static bool insideWindow(IntPtr child,IntPtr root,int owner){
    return child!=IntPtr.Zero&&pid(child)==owner&&GetAncestor(child,2)==root&&IsWindowVisible(child);
  }
  static string windowClass(IntPtr child){
    StringBuilder cls=new StringBuilder(256);GetClassName(child,cls,cls.Capacity);
    return cls.ToString();
  }
  static bool nativeButton(IntPtr child){
    return Regex.IsMatch(windowClass(child),@"^(Button$|WindowsForms[0-9]+\.BUTTON\.)",RegexOptions.IgnoreCase);
  }
  bool allowedKey(Target t){
    return buttonsOnly&&t.keypadOwner>0&&t.role=="button";
  }
  static bool independentButton(Target t){
    return t.direct&&(t.role=="button"||t.role=="checkbox"&&t.check.HasValue)&&nativeButton(t.child);
  }
  static IEnumerable<Point> buttonCorners(Rectangle r){
    foreach(int x in new int[]{r.Left+2,r.Right-3})foreach(int y in new int[]{r.Top+2,r.Bottom-3})
      yield return new Point(x,y);
  }
  static string nativeCaption(IntPtr child){
    require(nativeButton(child));
    StringBuilder text=new StringBuilder(128);
    IntPtr size;
    require(SendMessageTimeout(child,0x000D,new IntPtr(text.Capacity),text,2,60,out size)!=IntPtr.Zero);
    require(size.ToInt64()>0&&size.ToInt64()<=96);
    // Native CJK dialogs append a keyboard mnemonic which is not part of the spoken name.
    return Regex.Replace(text.ToString().Trim(),@"\s*(?:\(&[A-Za-z0-9]\)|（&[A-Za-z0-9]）)$","").Trim();
  }
  static void checkButton(Target t){
    // Limit WM_GETTEXT to native buttons. Never request an edit's content.
    require(independentButton(t));
    string label=nativeCaption(t.child);
    require(label==t.name||label.Replace("&","")==t.name);
    var state=new Target{child=t.child,enabled=IsWindowEnabled(t.child)};
    require(buttonState(state,GetWindowLong(t.child,-16))&&state.enabled&&state.role==t.role&&state.check==t.check);
    foreach(var p in buttonCorners(t.box))require(WindowFromPoint(p)==t.child);
  }
  static bool nativeText(IntPtr child){
    return Regex.IsMatch(windowClass(child),@"^(Edit$|RichEdit\w*$|WindowsForms[0-9]+\.(?:EDIT|RICHEDIT\w*)\.)",RegexOptions.IgnoreCase);
  }
  static Rectangle childBounds(IntPtr child){
    Rect r;require(GetWindowRect(child,out r));return Rectangle.FromLTRB(r.L,r.T,r.W,r.H);
  }
  static bool usableBox(Rectangle host,Rectangle box){
    return box.Width>=4&&box.Height>=4&&host.Contains(new Point(box.Left+box.Width/2,box.Top+box.Height/2));
  }
  static string runtimeId(UI.AutomationElement el){
    var parts=el.GetRuntimeId();require(parts!=null&&parts.Length>0);
    return String.Join(".",parts);
  }
  static string roleOf(UI.ControlType type){
    if(type==UI.ControlType.Button)return "button";
    if(type==UI.ControlType.Edit)return "edit";
    if(type==UI.ControlType.CheckBox)return "checkbox";
    if(type==UI.ControlType.RadioButton)return "radio";
    if(type==UI.ControlType.TabItem)return "tab";
    if(type==UI.ControlType.Hyperlink)return "link";
    if(type==UI.ControlType.MenuItem)return "menuitem";
    if(type==UI.ControlType.ListItem)return "listitem";
    return null;
  }
  static bool buttonState(Target t,int style){
    // WinForms owner-drawn push buttons, checkboxes and radios all use
    // BS_OWNERDRAW. BM_GETCHECK alone reports false on a checked managed box.
    int kind=style&15;
    if(kind==11){
      Guid iid=typeof(Accessibility.IAccessible).GUID;
      Accessibility.IAccessible acc;
      if(AccessibleObjectFromWindow(t.child,0xFFFFFFFC,ref iid,out acc)!=0||acc==null)return false;
      try{
        int role=Convert.ToInt32(acc.get_accRole(0));
        int state=Convert.ToInt32(acc.get_accState(0));
        if((state&0x20018000)!=0)return false;
        t.enabled=t.enabled&&(state&1)==0;
        if(role==43)t.role="button";
        else if(role==44){t.role="checkbox";if((state&32)==0)t.check=(state&16)!=0;}
        else if(role==45){t.role="radio";t.selected=(state&16)!=0;}
        else return false;
        return true;
      }finally{if(Marshal.IsComObject(acc))Marshal.ReleaseComObject(acc);}
    }
    if(kind==0||kind==1){t.role="button";return true;}
    if(kind==2||kind==3||kind==5||kind==6)t.role="checkbox";
    else if(kind==4||kind==9)t.role="radio";
    else return false;
    IntPtr value;
    if(SendMessageTimeout(t.child,0x00F0,IntPtr.Zero,IntPtr.Zero,2,40,out value)==IntPtr.Zero)return false;
    if(t.role=="radio")t.selected=value!=IntPtr.Zero;
    else if(value.ToInt64()<2)t.check=value!=IntPtr.Zero;
    return true;
  }
  class Scan {
    public WindowInfo selected;
    public string digits;
    public List<Target> items=new List<Target>();
    public bool truncated;
    public int nodes;
    public IntPtr window,lease;
    public int owner;
    public Rectangle client;
    public Stopwatch time=Stopwatch.StartNew();
    public bool stop(){
      if(items.Count>=maxControls||nodes>=160||time.ElapsedMilliseconds>700||GetProp(window,prop)!=lease){
        truncated=true;return true;
      }
      return false;
    }
    bool nativeChildren(){
      bool complete=Regex.IsMatch(windowClass(window),@"^(#32770$|WindowsForms[0-9]+\.Window\.)",RegexOptions.IgnoreCase);
      if(!complete)return false;
      IntPtr focused=activeChild(window);
      EnumChildWindows(window,delegate(IntPtr child,IntPtr arg){
        if(stop())return false;
        nodes++;
        if(!insideWindow(child,window,owner))return true;
        try{
          string cls=windowClass(child);
          if(Regex.IsMatch(cls,@"^(Static$|WindowsForms[0-9]+\.STATIC\.)",RegexOptions.IgnoreCase))return true;
          var r=childBounds(child);
          if(!usableBox(client,r))return true;
          int style=GetWindowLong(child,-16);
          var t=new Target{child=child,direct=true,box=r,outer=r,keyboard=focused==child,enabled=IsWindowEnabled(child),
            identity="native:"+child+":"+cls+":"+GetWindowLong(child,-12)};
          if(nativeText(child)){
            if((style&32)!=0)return true;
            t.name="输入框";t.role="edit";
          }else if(nativeButton(child)){
            if(!buttonState(t,style)){complete=false;return true;}
            t.name=nativeCaption(child);
            if(t.name.Length==0||sensitiveControl.IsMatch(t.name))return true;
          }else{complete=false;return true;}
          items.Add(t);
        }catch{complete=false;}
        return true;
      },IntPtr.Zero);
      return complete&&items.Count>0;
    }
    void walk(UI.AutomationElement parent,IntPtr ancestor,int depth){
      if(depth>7){truncated=true;return;}
      var walker=UI.TreeWalker.ControlViewWalker;
      for(var e=walker.GetFirstChild(parent);e!=null&&!stop();e=walker.GetNextSibling(e)){
        nodes++;
        try{
          var current=e.Current;
          if(current.ProcessId!=owner||current.IsOffscreen||current.IsPassword)continue;
          var handle=new IntPtr(current.NativeWindowHandle);
          var child=handle==IntPtr.Zero?ancestor:handle;
          if(!insideWindow(child,window,owner))continue;
          if(handle!=IntPtr.Zero&&items.Exists(old=>old.direct&&old.child==handle))continue;
          var type=current.ControlType;
          var role=roleOf(type);
          if(role==null){
            if(type!=UI.ControlType.Text&&type!=UI.ControlType.Image&&type!=UI.ControlType.TitleBar&&type!=UI.ControlType.Document)
              walk(e,child,depth+1);
            continue;
          }
          // WinForms often uses a decimal child handle for AutomationId.
          // It is never returned. Still skip semantic password/secret IDs.
          string localId=current.AutomationId??"";
          if(!Regex.IsMatch(localId,@"^\d+$")&&sensitiveControl.IsMatch(localId))continue;
          // Never read Name, Value, Text, labels or descendants of an edit.
          if(role=="edit"&&nativeText(child)&&(GetWindowLong(child,-16)&32)!=0)continue;
          string label=role=="edit"?"输入框":(current.Name??"").Trim();
          if(label.Length==0||label.Length>96||sensitiveControl.IsMatch(label))continue;
          var r=current.BoundingRectangle;
          if(r.IsEmpty||r.Width>8192||r.Height>8192)continue;
          var box=Rectangle.FromLTRB((int)Math.Round(r.Left),(int)Math.Round(r.Top),(int)Math.Round(r.Right),(int)Math.Round(r.Bottom));
          if(!usableBox(client,box))continue;
          var t=new Target{role=role,name=label,child=child,box=box,outer=childBounds(child),enabled=current.IsEnabled&&IsWindowEnabled(child),
            direct=handle!=IntPtr.Zero&&handle!=window,identity="uia:"+runtimeId(e),keyboard=current.HasKeyboardFocus};
          if(t.direct&&nativeText(child))t.keyboard=activeChild(window)==child;
          object pat;
          if(role=="checkbox"&&e.TryGetCurrentPattern(UI.TogglePattern.Pattern,out pat)){
            var state=((UI.TogglePattern)pat).Current.ToggleState;
            if(state!=UI.ToggleState.Indeterminate)t.check=state==UI.ToggleState.On;
          }else if((role=="radio"||role=="tab"||role=="listitem")&&e.TryGetCurrentPattern(UI.SelectionItemPattern.Pattern,out pat)){
            t.selected=((UI.SelectionItemPattern)pat).Current.IsSelected;
          }else if((role=="checkbox"||role=="radio")&&t.direct&&nativeButton(child)){
            IntPtr state;
            if(SendMessageTimeout(child,0x00F0,IntPtr.Zero,IntPtr.Zero,2,40,out state)!=IntPtr.Zero&&state.ToInt64()<2){
              if(role=="checkbox")t.check=state!=IntPtr.Zero;else t.selected=state!=IntPtr.Zero;
            }
          }
          items.Add(t);
        }catch(UI.ElementNotAvailableException){truncated=true;}
        catch(InvalidOperationException){truncated=true;}
        catch(COMException){truncated=true;}
      }
    }
    public Scan read(){
      require(GetProp(window,prop)==lease&&pid(window)==owner);
      if(selected!=null&&selected.keypad!=IntPtr.Zero){readKeypad(this,selected);return this;}
      if(nativeChildren()||stop())return this;
      var root=UI.AutomationElement.FromHandle(window);
      require(root.Current.ProcessId==owner&&new IntPtr(root.Current.NativeWindowHandle)==window);
      walk(root,window,1);
      return this;
    }
  }
  Scan scan(Rectangle client){
    require(pendingScan==null||pendingScan.IsCompleted);
    Scan s=new Scan{selected=granted.Find(w=>w.handle==h),window=h,owner=process,client=client,lease=nonce};
    pendingScan=System.Threading.Tasks.Task.Run(()=>s.read());
    // Keep the overlay responsive while a cross-process UIA provider responds.
    while(!pendingScan.IsCompleted&&s.time.ElapsedMilliseconds<1050){Application.DoEvents();pendingScan.Wait(5);}
    require(pendingScan.Status==System.Threading.Tasks.TaskStatus.RanToCompletion);
    return pendingScan.Result;
  }
  void verifyVirtualHit(Target t){
    require(pendingHit==null||pendingHit.IsCompleted);
    int owner=process;IntPtr root=h,lease=nonce;
    var center=t.center;
    pendingHit=System.Threading.Tasks.Task.Run(()=>{
      if(GetProp(root,prop)!=lease||WindowFromPoint(center)!=t.child||GetForegroundWindow()!=root)return false;
      var actual=UI.AutomationElement.FromPoint(new System.Windows.Point(center.X,center.Y));
      return actual.Current.ProcessId==owner&&"uia:"+runtimeId(actual)==t.identity;
    });
    var clock=Stopwatch.StartNew();
    while(!pendingHit.IsCompleted&&clock.ElapsedMilliseconds<300){Application.DoEvents();pendingHit.Wait(5);}
    require(pendingHit.Status==System.Threading.Tasks.TaskStatus.RanToCompletion&&pendingHit.Result);
  }
  // If our own chat obscures the requested button, reveal the leased
  // window without activating it or moving it. Never move a third party.
  bool revealNamed(string name){
    if(!buttonsOnly||!isHost(GetForegroundWindow())||String.IsNullOrEmpty(name)||name.Length>64)return false;
    var v=controlView;
    if(v==null||v.changed||!v.host||!matchesView(v,bounds(h)))return false;
    var matches=new List<Target>();
    foreach(var item in v.items.Values)if(item.name==name)matches.Add(item);
    if(matches.Count!=1||!matches[0].enabled)return false;
    var t=matches[0];
    IntPtr cover=WindowFromPoint(t.center);
    if(cover==IntPtr.Zero||GetAncestor(cover,2)!=host||pid(cover)!=hostProcess)return false;
    if(GetProp(h,prop)!=nonce||!isHost(GetForegroundWindow())||pid(h)!=process)return false;
    // SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE. No always-on-top flag.
    beforeInput();
    if(!SetWindowPos(host,h,0,0,0,0,0x13))return false;
    controlView=null;validating=null;settle(75);
    return true;
  }
  object inspectControls(Target clicked=null){
    check();
    IntPtr initial=GetForegroundWindow();
    var v=new ControlView{window=h,initial=initial,front=initial==h,host=isHost(initial),peer=namedAnchor(initial),client=Bounds,keyboard=activeChild(h)};
    if(v.host)v.hostWindow=initial;
    validating=v;
    var data=scan(v.client);
    check();require(matchesView(v,Bounds));
    if(clicked!=null&&clicked.role=="edit"){
      // A posted click may be ignored, or focus may be redirected. In neither
      // case may a subsequent type use whichever edit happens to have focus.
      if(!v.front||v.keyboard!=clicked.child||!data.items.Exists(t=>t.enabled&&t.keyboard&&
        t.child==clicked.child&&t.role=="edit"&&t.identity==clicked.identity&&t.box==clicked.box))
        return new {uncertain=true,blocked="已发送点击，但目标输入框没有取得焦点。请重新检查，不要直接输入。"};
    }
    if(buttonsOnly&&clicked!=null&&clicked.role=="checkbox"&&clicked.check.HasValue){
      var boxes=data.items.FindAll(t=>t.name==clicked.name);
      if(data.truncated||boxes.Count!=1||boxes[0].child!=clicked.child||boxes[0].identity!=clicked.identity||
          boxes[0].role!="checkbox"||boxes[0].check!=(!clicked.check.Value))
        return new {uncertain=true,blocked="已发送点击，但原复选框状态未确认。请核对，勿重复点击。"};
    }
    var rows=new List<object>();
    foreach(var t in data.items){
      int id=checked(++nextRef);
      var row=new Dictionary<string,object>{{"ref",id},{"name",t.name},{"role",t.role},{"enabled",t.enabled}};
      row["actionable"]=t.enabled&&(v.front||(v.host||v.peer)&&(independentButton(t)||allowedKey(t)));
      if(t.check.HasValue)row["checked"]=t.check.Value;
      if(t.selected.HasValue)row["selected"]=t.selected.Value;
      if(t.keyboard&&v.front)row["focused"]=true;
      rows.Add(row);v.items.Add(id,t);
    }
    v.partial=data.truncated;
    controlView=v;
    bool digitVerified=false;
    if(clicked!=null&&clicked.keypadOwner>0&&Regex.IsMatch(clicked.name,"^[0-9]$")){
      digitVerified=!String.IsNullOrEmpty(data.digits)&&data.digits.EndsWith(clicked.name)&&clicked.before!=data.digits;
      require(digitVerified);
    }
    return new {layout=layoutInfo(),controls=rows,digitVerified=digitVerified,foreground=v.front,hostForeground=v.host,peerForeground=v.peer,monitor=Screen.FromHandle(h).DeviceName,truncated=data.truncated};
  }
  void settle(int ms){
    var clock=Stopwatch.StartNew();
    while(clock.ElapsedMilliseconds<ms){Application.DoEvents();Thread.Sleep(5);}
  }
  object controlCommand(Dictionary<string,object> a,string op){
    var v=controlView;controlView=null;frame=false;
    bool sent=false;
    string stage="window";
    try{
      if(op=="inspect"){
        if(a.ContainsKey("window")){
          int index=(int)a["window"]-1;require(index>=0&&index<granted.Count);
          var item=granted[index];require(GetProp(item.handle,prop)==nonce&&pid(item.handle)==item.process);
          if(item.handle!=h){h=item.handle;process=item.process;focus=h;pointer=new Point(-1,-1);Invalidate();}
        }
        // A window can finish laying out or move focus during its first UIA scan.
        // Retry a read once under the same lease, never replay a click or key.
        stage="inspect";
        try{
          var result=inspectControls();
          if(a.ContainsKey("requested")&&revealNamed((string)a["requested"]))return inspectControls();
          return result;
        }
        catch{
          validating=null;controlView=null;
          settle(60);check();
          return inspectControls();
        }
      }
      check();
      if(op=="focus"){
        var origin=GetForegroundWindow();
        if(origin!=h){
          if(buttonsOnly&&(v==null||!matchesView(v,Bounds)||origin!=v.initial||(!isHost(origin)&&!namedAnchor(origin))))
            return new {blocked="前台已变化或无法确认，已停止。请返回 TechCode 后重新发出指令。"};
          beforeInput();
          bool requested=SetForegroundWindow(h);
          // Single foreground request. Observe a slow transition, without
          // stealing focus back or sleeping through cancellation.
          var clock=Stopwatch.StartNew();
          while(requested&&clock.ElapsedMilliseconds<450){
            var front=GetForegroundWindow();
            if(front==h||front!=origin&&front!=IntPtr.Zero)break;
            settle(12);beforeInput();
          }
          check();
        }
        if(GetForegroundWindow()!=h)return new {blocked="目标窗口未取得前台，已停止。请检查目标应用是否有弹窗或正处于锁屏。"};
        return true;
      }
      bool follow=buttonsOnly&&op=="activate";
      if(v==null||(!v.front&&!v.host&&!v.peer)||!matchesView(v,follow?v.client:Bounds,true))
        return new {blocked="控件已过期或前台窗口、焦点已变化，请先 focus 并重新 inspect。"};
      Target t=null;
      if(op=="activate"||op=="indicate"){
        if(!v.items.TryGetValue((int)a["ref"],out t)||!t.enabled)
          return new {blocked="控件编号无效、已过期或控件不可用，请重新 inspect。"};
      }else{
        foreach(var item in v.items.Values)if(item.keyboard&&item.enabled&&item.child==v.keyboard){require(t==null);t=item;}
        if(t==null||op=="type"&&t.role!="edit")
          return new {blocked="没有已确认的输入焦点，请先激活可输入控件并核实焦点。"};
      }
      validating=v;
      bool allowHost=(op=="activate"||op=="indicate")&&independentButton(t)||op=="activate"&&allowedKey(t);
      if(!allowHost&&(!v.front||v.changed))return new {blocked="此控件需要目标窗口始终位于前台，请切换后重新检查。"};
      stage="refresh";
      if(follow){
        var root=granted.Find(item=>item.handle==h);
        if(root==null||title(h)!=root.label)
          return new {blocked="窗口标题或内容已变化，未点击。请确认目标后重新发起。"};
        bool foregroundButton=v.front&&!v.changed&&t.role=="button"&&t.identity.StartsWith("uia:");
        if(v.partial||String.IsNullOrEmpty(t.name)||!independentButton(t)&&!foregroundButton&&t.keypadOwner==0)
          return new {blocked="无法核对唯一按钮，未点击。请重新检查窗口。"};
        // Resolve by the same owner, native object, role, state and label.
        // A different button at the old point or a label-only match is invalid.
        var updatedBox=Bounds;
        var live=scan(updatedBox);
        var matches=live.items.FindAll(item=>item.name==t.name);
        if(live.truncated||matches.Count!=1||!matches[0].sameObject(t,allowHost&&v.changed))
          return new {blocked="按钮不唯一、已更换或状态已变化，未点击。请重新核对目标。"};
        var next=matches[0];
        if(updatedBox!=v.client||next.box!=t.box||next.outer!=t.outer){
          // Wait once for reflow. If it is still moving do not chase it.
          settle(60);check();
          if(Bounds!=updatedBox||!matchesView(v,v.client,true))return new {blocked="窗口仍在移动，未点击。请等窗口停稳后重试。"};
          var settled=scan(updatedBox);
          var again=settled.items.FindAll(item=>item.name==t.name);
          if(settled.truncated||again.Count!=1||!again[0].same(next,false))
            return new {blocked="按钮仍在变化，未点击。请等界面稳定后重试。"};
          next=again[0];
        }
        require(title(h)==root.label&&bounds(h)==updatedBox);
        v.client=updatedBox;t=next;
      }else{
        var fresh=scan(v.client);
        require(fresh.items.Exists(item=>item.same(t,allowHost&&v.changed)));
      }
      stage="focus";
      check();require(matchesView(v,Bounds,allowHost)&&(t.keypadOwner!=0?calculatorChild(t.child,h,t.keypadOwner):insideWindow(t.child,h,process))&&IsWindowEnabled(t.child));
      focus=t.child;
      var center=t.center;
      var nextPoint=new Point(center.X-Left,center.Y-Top);
      bool hideOverlay=!t.direct||WindowFromPoint(center)==Handle;
      if(!hideOverlay&&allowHost)foreach(var p in buttonCorners(t.box))if(WindowFromPoint(p)==Handle){hideOverlay=true;break;}
      bool nativeClick=op=="activate"&&t.direct&&nativeButton(focus);
      if(hideOverlay)Hide();
      try{
        Application.DoEvents();
        stage="hit";
        if(WindowFromPoint(center)!=focus){
          var hit=WindowFromPoint(center);
          if(hit!=IntPtr.Zero&&isHost(GetAncestor(hit,2)))return new {blocked="TechCode 挡住了按钮，请移开对话窗口后重试。没有发送点击。"};
          return new {blocked="目标控件被遮挡，未发送点击。请先露出目标窗口。"};
        }
        stage="object";
        UI.InvokePattern keypad=t.keypadOwner==0?null:verifyKey(t);
        if(keypad==null&&!t.direct)verifyVirtualHit(t);
        stage="layout";
        require(childBounds(focus)==t.outer);
        stage="button";
        if(keypad!=null){
          require(!v.changed);
          foreach(var p in buttonCorners(t.box))require(WindowFromPoint(p)==focus);
        }else if(allowHost)checkButton(t);
        stage="final";
        if(follow)require(title(h)==granted.Find(item=>item.handle==h).label);
        require(matchesView(v,bounds(h),allowHost)&&WindowFromPoint(center)==focus);
        if(op=="indicate"){
          // Static, non-activating marker. Never focus the control or send input.
          require(guide&&v.client.Contains(t.box)&&!t.box.IsEmpty);
          if(hideOverlay){Show();SetWindowPos(Handle,(IntPtr)(-1),0,0,0,0,0x53);hideOverlay=false;}
          indicated=new Rectangle(t.box.X-Left,t.box.Y-Top,t.box.Width,t.box.Height);
          try{
            Refresh();
            var clock=Stopwatch.StartNew();
            while(clock.ElapsedMilliseconds<1450){
              if(!matchesView(v,bounds(h),allowHost)||!(t.keypadOwner!=0?calculatorChild(t.child,h,t.keypadOwner):insideWindow(t.child,h,process))||
                !IsWindowEnabled(t.child)||childBounds(t.child)!=t.outer||!IsWindowVisible(Handle))break;
              settle(30);
            }
            return new {indicated=clock.ElapsedMilliseconds>=300};
          }finally{indicated=Rectangle.Empty;Invalidate();}
        }
        if(op=="activate"){
          if(keypad!=null){
            require(GetProp(h,prop)==nonce&&calculatorChild(focus,h,t.keypadOwner)&&!v.changed&&GetForegroundWindow()==v.initial&&WindowFromPoint(center)==focus);
            beforeInput();sent=true;keypad.Invoke();
          }else if(nativeClick){
            // Send a single bounded, directed BM_CLICK. On success the native
            // handler returned, so read back immediately rather than guessing
            // a fixed delay. Timeout or modal reentrancy must never retry.
            require(GetProp(h,prop)==nonce&&insideWindow(focus,h,process)&&IsWindowEnabled(h)&&IsWindowEnabled(focus));
            IntPtr result;
            beforeInput();sent=true;
            require(SendMessageTimeout(focus,0x00F5,IntPtr.Zero,IntPtr.Zero,35,180,out result)!=IntPtr.Zero);
          }
          else{
            Point p=center;require(ScreenToClient(focus,ref p));
            int at=(p.X&65535)|(p.Y<<16);
            post(0x200,0,at);postPair(0x201,1,at,0x202,0,at);
          }
        }else if(op=="type"){
          foreach(char ch in (string)a["text"]){require(GetForegroundWindow()==h&&activeChild(h)==focus);post(0x102,(int)ch,1);}
        }else{
          int code=(int)a["code"];postPair(0x100,code,1,0x101,code,unchecked((int)0xc0000001));
        }
        sent=true;
      }finally{
        if(hideOverlay){
          if(sent)pointer=nextPoint;
          Show();SetWindowPos(Handle,(IntPtr)(-1),0,0,0,0,0x53);Refresh();
        }else if(sent)drawPointer(nextPoint);
      }
      if(op!="activate")return true;
      stage="readback";
      // A native handler can post a foreground/focus change just before it
      // returns. Drain pending events before taking the next observation.
      if(nativeClick)Application.DoEvents();else settle(35);
      object updated;
      try{updated=inspectControls(t);}
      catch{
        // One fresh read, only for the SAME acknowledged independent button.
        // Do not invoke it again, restore focus, or retry uncertain sends.
        if(!nativeClick||!buttonsOnly||!independentButton(t)||pendingScan!=null&&!pendingScan.IsCompleted)throw;
        validating=null;controlView=null;
        settle(40);
        var fg=GetForegroundWindow();
        require(fg==h||isHost(fg)||namedAnchor(fg));
        require(pid(h)==process&&GetProp(h,prop)==nonce&&Bounds==v.client&&bounds(h)==v.client);
        beforeInput();
        updated=inspectControls(t);
      }
      if(buttonsOnly&&GetForegroundWindow()==h)lastNamed=h;
      return updated;
    }catch{
      controlView=null;
      if(sent)return new {uncertain=true,blocked=stage=="readback"?"操作已发送，暂时无法读回结果。请核对目标，不要重复点击。":"输入请求的结果未确认。请重新检查控件，勿重复操作。"};
      return new {blocked="控件不可用、已变化、被遮挡或读取超时，未完成操作，请重新 inspect。["+stage+"]"};
    }finally{validating=null;}
  }
`
