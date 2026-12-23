// Windows may put the Calculator CoreWindow in a different process from
// its frame. This adapter never grants cross-process text, keys or coordinates.
// Only the verified package's visible keypad can supply invokable buttons.
export const calculatorSource=String.raw`
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access,bool inherit,int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  static extern int GetPackageFamilyName(IntPtr process,ref uint length,StringBuilder family);
  static bool calculatorPackage(int owner){
    var p=OpenProcess(0x1000,false,owner);
    if(p==IntPtr.Zero)return false;
    try{
      var family=new StringBuilder(128);
      uint length=(uint)family.Capacity;
      return GetPackageFamilyName(p,ref length,family)==0&&
        family.ToString()=="Microsoft.WindowsCalculator_8wekyb3d8bbwe";
    }finally{CloseHandle(p);}
  }
  static bool calculatorChild(IntPtr child,IntPtr root,int owner){
    return child!=IntPtr.Zero&&owner>0&&pid(child)==owner&&IsWindowVisible(child)&&
      IsWindowEnabled(child)&&GetAncestor(child,2)==root&&
      windowClass(child)=="Windows.UI.Core.CoreWindow"&&calculatorPackage(owner);
  }
  static void mapCalculator(WindowInfo w){
    if(!String.Equals(w.app,"ApplicationFrameHost",StringComparison.OrdinalIgnoreCase)||
       windowClass(w.handle)!="ApplicationFrameWindow")return;
    var candidates=new List<IntPtr>();
    EnumChildWindows(w.handle,delegate(IntPtr child,IntPtr arg){
      try{if(calculatorChild(child,w.handle,pid(child)))candidates.Add(child);}catch{}
      return candidates.Count<2;
    },IntPtr.Zero);
    if(candidates.Count!=1)return;
    w.keypad=candidates[0];w.keypadOwner=pid(w.keypad);
    w.app="CalculatorApp";
  }
  static string keyLabel(string id){
    var m=Regex.Match(id??"","^num([0-9])Button$");
    if(m.Success)return m.Groups[1].Value;
    switch(id){
      case "plusButton":return "+";
      case "minusButton":return "-";
      case "multiplyButton":return "×";
      case "divideButton":return "÷";
      case "equalButton":return "=";
      case "decimalSeparatorButton":return ".";
      case "clearButton":return "C";
      case "clearEntryButton":return "CE";
      case "percentButton":return "%";
      default:return null;
    }
  }
  static void readKeypad(Scan s,WindowInfo w){
    var child=w.keypad;
    require(calculatorChild(child,s.window,w.keypadOwner));
    var root=UI.AutomationElement.FromHandle(child);
    require(root.Current.ProcessId==w.keypadOwner&&new IntPtr(root.Current.NativeWindowHandle)==child);
    // This value never crosses IPC. Only whether the requested digit is newly visible does.
    var display=root.FindFirst(UI.TreeScope.Descendants,new UI.PropertyCondition(UI.AutomationElement.AutomationIdProperty,"CalculatorResults"));
    if(display!=null&&display.Current.ProcessId==w.keypadOwner&&!display.Current.IsOffscreen&&!display.Current.IsPassword){
      var value=display.Current.Name;
      if(!String.IsNullOrEmpty(value)&&value.Length<160)s.digits=Regex.Replace(value,"[^0-9]","");
    }
    var controls=root.FindAll(UI.TreeScope.Descendants,
      new UI.PropertyCondition(UI.AutomationElement.ControlTypeProperty,UI.ControlType.Button));
    if(controls.Count>128){s.truncated=true;return;}
    foreach(UI.AutomationElement e in controls){
      if(s.stop())return;
      var c=e.Current;
      if(c.ProcessId!=w.keypadOwner||c.IsPassword||c.IsOffscreen)continue;
      string name=keyLabel(c.AutomationId);
      if(name==null)continue;
      var r=c.BoundingRectangle;
      if(r.IsEmpty)continue;
      var box=Rectangle.FromLTRB((int)Math.Round(r.Left),(int)Math.Round(r.Top),(int)Math.Round(r.Right),(int)Math.Round(r.Bottom));
      if(!usableBox(s.client,box)||!s.client.Contains(box))continue;
      s.items.Add(new Target{role="button",name=name,child=child,box=box,outer=childBounds(child),
        enabled=c.IsEnabled,identity="key:"+runtimeId(e),keypadOwner=w.keypadOwner,before=s.digits});
    }
  }
  // Re-resolve the exact visible object at the point. No click fallback if
  // the provider fails. Never call Invoke from the asynchronous lookup worker.
  UI.InvokePattern verifyKey(Target t){
    int owner=t.keypadOwner;
    var center=t.center;
    require(calculatorChild(t.child,h,owner)&&(GetForegroundWindow()==h||allowedKey(t)&&(isHost(GetForegroundWindow())||namedAnchor(GetForegroundWindow())))&&WindowFromPoint(center)==t.child);
    var lookup=System.Threading.Tasks.Task.Run(()=>{
      var e=UI.AutomationElement.FromPoint(new System.Windows.Point(center.X,center.Y));
      require(e.Current.ProcessId==owner&&e.Current.IsEnabled&&!e.Current.IsOffscreen&&!e.Current.IsPassword&&
        e.Current.ControlType==UI.ControlType.Button&&keyLabel(e.Current.AutomationId)==t.name&&
        "key:"+runtimeId(e)==t.identity);
      return (UI.InvokePattern)e.GetCurrentPattern(UI.InvokePattern.Pattern);
    });
    var clock=Stopwatch.StartNew();
    while(!lookup.IsCompleted&&clock.ElapsedMilliseconds<450){Application.DoEvents();lookup.Wait(5);}
    require(lookup.Status==System.Threading.Tasks.TaskStatus.RanToCompletion);
    return lookup.Result;
  }
`
