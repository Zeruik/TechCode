import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import path from 'node:path'
import {nativeSource} from '../src/desktop.win.mjs'
import {bootstrap} from '../src/desktop.mjs'

// Exercise the actual topology guard and encoder using only in-memory geometry
// and pixels. Never create a Form, inspect a desktop, or enter the helper loop.
const fixture=String.raw`
  static DisplayArea fakeDisplay(string id,int index,int left){
    return new DisplayArea{id=id,handle=(IntPtr)index,primary=index==1,dpiX=96,dpiY=96,
      box=new Rectangle(left,0,1920,1080),work=new Rectangle(left,0,1920,1040)};
  }
  static void rejectDisplay(List<DisplayArea> a,List<DisplayArea> b,string id){
    try{pickDisplay(a,b,id);}catch(InvalidOperationException){return;}
    throw new Exception("stale display selection accepted");
  }
  public static void TestFakeDisplay(){
    var primary=fakeDisplay("first",1,0);
    var left=fakeDisplay("left",2,-1920);
    var saved=new List<DisplayArea>{primary,left};
    var first=fakeDisplay("first",1,0);
    var second=fakeDisplay("left",2,-1920);
    var current=new List<DisplayArea>{second,first};
    require(pickDisplay(saved,current,"left")==left);
    require(pickDisplay(saved,current,"first")==primary);
    rejectDisplay(null,current,"first");
    rejectDisplay(saved,current,"");
    rejectDisplay(saved,current,"unknown");
    rejectDisplay(saved,new List<DisplayArea>{first},"first");
    rejectDisplay(saved,new List<DisplayArea>{first,second,fakeDisplay("third",3,1920)},"left");
    second.box=new Rectangle(-1920,-600,1920,1080);
    rejectDisplay(saved,current,"left");
    second.box=left.box;second.dpiX=144;
    rejectDisplay(saved,current,"first");
    second.dpiX=96;first.handle=(IntPtr)99;
    rejectDisplay(saved,current,"left");
    first.handle=(IntPtr)1;first.work=new Rectangle(0,0,1920,1024);
    rejectDisplay(saved,current,"left");
    first.work=primary.work;first.primary=false;
    rejectDisplay(saved,current,"first");
    require(protectedScreenItem.IsMatch("Windows Security")&&protectedScreenItem.IsMatch("登录")&&
      protectedScreenItem.IsMatch("Password")&&!protectedScreenItem.IsMatch("Sample editor"));
    using(var image=new Bitmap(1920,1080,PixelFormat.Format24bppRgb)){
      using(var g=Graphics.FromImage(image)){
        g.Clear(Color.Blue);
        g.FillRectangle(Brushes.Red,0,0,960,1080);
      }
      var items=new List<object>{new {window=1,x=-1850,y=40,width=800,height=720,monitor=left.id,visible=true}};
      var message=json.Serialize(screenJpeg(image,left,items));
      var data=json.Deserialize<Dictionary<string,object>>(message);
      using(var memory=new MemoryStream(Convert.FromBase64String((string)data["jpeg"])))
      using(var decoded=new Bitmap(memory)){
        require(decoded.Width==1280&&decoded.Height==720);
        var a=decoded.GetPixel(100,360);var b=decoded.GetPixel(1180,360);
        require(a.R>220&&a.B<30&&b.B>220&&b.R<30);
      }
      Console.WriteLine(message);
    }
  }`

test('monitor overview consumes old input, is never used for coordinates and validates around capture',()=>{
  const capture=nativeSource.slice(nativeSource.indexOf('object monitorOverview()'),nativeSource.indexOf('object command('))
  assert.equal(nativeSource.split('.CopyFromScreen(').length,2)
  const [before,after]=capture.split('.CopyFromScreen(')
  for(const token of ['frame=false','controlView=null','gestureView=null','lastLayout=null','verifyDisplayWindows()','canViewScreen(area)','ensureDisplay()'])
    assert.ok(before.includes(token),token)
  assert.match(after,/area.Location,Point.Empty,area.Size/)
  for(const token of ['verifyDisplayWindows()','canViewScreen(area)','ensureDisplay()'])assert.ok(after.includes(token),token)
  assert.match(nativeSource,/sharedScreen==null\?overview\(\):monitorOverview\(\)/)
  assert.match(nativeSource,/sharedScreen.box.Contains\(a\)/)
})

test('Windows monitor guard rejects stale selectors and JPEG reports signed display coordinates',{skip:process.platform!=='win32'},()=>{
  const marker='  public static void Run()'
  assert.equal(nativeSource.split(marker).length,2)
  assert.equal(bootstrap.split('[WindowLink]::Run()').length,2)
  const source=nativeSource.replace(marker,()=>fixture+'\n'+marker)
  const script=bootstrap.replace('[WindowLink]::Run()','[WindowLink]::TestFakeDisplay()')
  const result=spawnSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {input:Buffer.from(source).toString('base64')+'\n',encoding:'utf8',timeout:30000,windowsHide:true})
  assert.equal(result.status,0,result.stderr||result.error?.message)
  const info=JSON.parse(result.stdout)
  assert.equal(info.monitor,'left')
  assert.deepEqual(info.screen,{id:'left',primary:false,x:-1920,y:0,width:1920,height:1080})
  assert.deepEqual(info.windows,[{window:1,x:-1850,y:40,width:800,height:720,monitor:'left',visible:true}])
  assert.equal(info.width,1280)
  assert.equal(info.height,720)
  const bytes=Buffer.from(info.jpeg,'base64')
  assert.equal(bytes.readUInt16BE(0),0xffd8)
  assert.equal(bytes.readUInt16BE(bytes.length-2),0xffd9)
})
