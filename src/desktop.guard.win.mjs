// Created by the host only. A fresh, short lease belongs to one native
// process. The activity timestamp contains no button, screen or text data.
export const guardSource=String.raw`
  [StructLayout(LayoutKind.Sequential)] struct Activity { public uint size,time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Activity info);
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int id);
  [DllImport("kernel32.dll")] static extern bool PeekNamedPipe(IntPtr pipe,IntPtr bytes,
    uint size,IntPtr count,IntPtr available,IntPtr left);
  readonly Stopwatch grantClock=new Stopwatch();
  Guid grantId;
  long grantLimit;
  int nextSequence;
  uint lastActivity;
  bool nativeSession;
  uint activity(){
    var info=new Activity();info.size=(uint)Marshal.SizeOf(info);
    require(GetLastInputInfo(ref info));
    return info.time;
  }
  bool receive(Dictionary<string,object> a){
    var op=(string)a["op"];
    if(!grantClock.IsRunning&&(op=="list"||op=="monitors"||op=="allDisplays"))return true;
    var stamp=(Dictionary<string,object>)a["stamp"];
    var key=new Guid((string)stamp["lease"]);
    int ms=(int)stamp["remaining"];
    require(key!=Guid.Empty&&ms>0&&ms<=300000&&nextSequence==(int)stamp["sequence"]);
    if(!grantClock.IsRunning){
      require(op=="arm"&&nextSequence==0);
      grantId=key;grantLimit=ms;grantClock.Start();
      lastActivity=activity();
    }
    require(grantId==key&&grantClock.ElapsedMilliseconds<grantLimit);
    grantLimit=Math.Min(grantLimit,grantClock.ElapsedMilliseconds+ms);
    nextSequence=checked(nextSequence+1);
    var now=activity();
    // Host clicks (such as responding to an approval) precede the command.
    // Taking over a target by hand invalidates an outstanding action.
    if(now!=lastActivity){
      if(op!="inspect"&&op!="see"&&!isHost(GetForegroundWindow()))return false;
      lastActivity=now;
    }
    return true;
  }
  void beforeInput(){
    if(!nativeSession)return; // only in-process fixtures have no pipe
    require(grantClock.IsRunning&&!guide&&grantClock.ElapsedMilliseconds<grantLimit);
    require(activity()==lastActivity);
    // Called from command handling only. A pending ReadLine could otherwise
    // keep PeekNamedPipe waiting while there is no action in flight.
    require(PeekNamedPipe(GetStdHandle(-10),IntPtr.Zero,0,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero));
  }
  void postPair(uint down,int key,int where,uint up,int released,int end){
    IntPtr original=focus;
    post(down,key,where);
    try{post(up,released,end);}
    catch{
      if(GetProp(h,prop)==nonce&&pid(h)==process&&pid(original)==process&&GetAncestor(original,2)==h){
        if(down==0x201)PostMessage(original,0x1F,IntPtr.Zero,IntPtr.Zero);
        PostMessage(original,up,(IntPtr)released,(IntPtr)(down==0x201?-1:end));
      }
      throw;
    }
  }
`
