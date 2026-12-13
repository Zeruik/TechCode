import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {bootstrap,command} from '../src/desktop.mjs'
import {nativeSource} from '../src/desktop.win.mjs'
import {localBody} from '../src/convert.mjs'

// Manual two-monitor acceptance with one local vision model and two synthetic forms.
const fixture = `
  public static void TestVision() {
    SetProcessDPIAware();
    using(Form decoy=new Form())
    using(Form f=new Form())
    using(WindowLink w=new WindowLink()) {
      require(Screen.AllScreens.Length>=2);
      f.StartPosition=FormStartPosition.Manual;f.Location=Screen.AllScreens[1].WorkingArea.Location;f.TopMost=true;
      decoy.StartPosition=FormStartPosition.Manual;decoy.Location=Screen.AllScreens[0].WorkingArea.Location;decoy.Text="Reference";decoy.BackColor=Color.Gray;decoy.TopMost=true;decoy.Show();ShowWindow(decoy.Handle,4);
      f.Text="Sample"; f.ClientSize=new Size(320,160);
      int target=new Random().Next(2), selected=-1;
      for(int i=0;i<2;i++){
        int index=i;
        var b=new Button {Left=160*i, Top=0, Width=160, Height=160,
          FlatStyle=FlatStyle.Flat, UseVisualStyleBackColor=false,
          BackColor=i==target?Color.Blue:Color.Yellow};
        b.Click+=(s,e)=>{selected=index;};
        f.Controls.Add(b);
      }
      f.Show(); ShowWindow(f.Handle,4); Application.DoEvents();
      for(int n=0;n<25;n++){Application.DoEvents();Thread.Sleep(40);} var item=new WindowInfo{id="fixture",process=pid(f.Handle),handle=f.Handle,label=title(f.Handle)};
      w.entries.Add(item.id,item);
      w.entries.Add("ref",new WindowInfo{id="ref",app="Reference",process=pid(decoy.Handle),handle=decoy.Handle,label=title(decoy.Handle)});item.app="Palette";
      w.command(new Dictionary<string,object>{{"op","arm"},{"id","ref"},{"others",new string[]{item.id}}});
      Console.WriteLine(json.Serialize(w.command(new Dictionary<string,object>{{"op","see"},{"window",0}})));
      var idLine=System.Threading.Tasks.Task.Factory.StartNew(()=>Console.ReadLine());
      while(!idLine.IsCompleted){Application.DoEvents();System.Threading.Thread.Sleep(15);}
      int chosen=int.Parse(idLine.Result);require(chosen==2);
      Console.WriteLine(json.Serialize(w.command(new Dictionary<string,object>{{"op","see"},{"window",chosen}})));
      var reply=System.Threading.Tasks.Task.Factory.StartNew(()=>Console.ReadLine()); while(!reply.IsCompleted){Application.DoEvents();System.Threading.Thread.Sleep(15);} var click=json.Deserialize<Dictionary<string,object>>(reply.Result);
      require((string)click["op"]=="click");
      w.command(click); Application.DoEvents();
      require(selected==target); Console.WriteLine("confirmed");
    }
  }`
const model='qwen3.5:4b'
async function post(route,body) {
  const res=await fetch('http://127.0.0.1:11434/api/'+route,{method:'POST',redirect:'error',signal:AbortSignal.timeout(90000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  assert.ok(res.ok,route+' '+res.status)
  return res.json()
}
const meta=await post('show',{model})
assert(meta.capabilities?.includes('vision')&&!meta.remote_model&&!meta.remote_host)
const script=bootstrap.replace('[WindowLink]::Run()','try { [WindowLink]::TestVision() } catch { [Console]::Error.WriteLine($_.Exception.InnerException.ToString()); exit 1 }')
const helper=spawn('powershell.exe',['-NoProfile','-NonInteractive','-STA','-OutputFormat','Text','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,stdio:['pipe','pipe','inherit']})
const exited=new Promise(resolve=>helper.once('close',(code,signal)=>resolve({code,signal})))
const lines=createInterface({input:helper.stdout})[Symbol.asyncIterator]()
const timer=setTimeout(()=>helper.kill(),120000)
try {
  helper.stdin.write(Buffer.from(nativeSource.replace('void require(bool v)','void require(bool v,[System.Runtime.CompilerServices.CallerLineNumber] int line=0)').replace('if(!v)throw new InvalidOperationException()','if(!v)throw new InvalidOperationException(line.ToString())').replace('  public static void Run()',fixture+'\n  public static void Run()')).toString('base64')+'\n')
  const overview=JSON.parse((await lines.next()).value)
  const task=localBody({system:'Answer with just the number.',messages:[{role:'user',content:[{type:'image',source:{type:'base64',media_type:'image/jpeg',data:overview.jpeg}},{type:'text',text:'Which numbered window contains blue and yellow buttons? Answer 1 or 2.'}]}],tools:[],max_tokens:16},model,'none')
  const response=await post('chat',{...task,stream:false,options:{temperature:0,num_ctx:4096}})
  const choice=response.message.content.trim().match(/^[12][.!]?$/)
  assert.ok(choice,'no window selected');helper.stdin.write(choice[0][0]+'\n')
  const {jpeg,width,height}=JSON.parse((await lines.next()).value)
  assert.equal(width,320);assert.equal(height,160)
  const req=localBody({system:'Choose one answer.',messages:[{role:'user',content:[{type:'image',source:{type:'base64',media_type:'image/jpeg',data:jpeg}},{type:'text',text:'Which side of this window is blue? Reply with just left or right.'}]}],tools:[],max_tokens:12},model,'none')
  const result=await post('chat',{...req,stream:false,keep_alive:0,options:{...req.options,temperature:0,num_ctx:4096}})
  const side=result.message.content.trim().toLowerCase().replace(/[.!]$/,'')
  assert.ok(['left','right'].includes(side),'unrecognized selection')
  helper.stdin.end(JSON.stringify(command({op:'click',x:side==='left'?80:240,y:80}))+'\n')
  assert.equal((await lines.next()).value,'confirmed')
  assert.deepEqual(await exited,{code:0,signal:null},'the Windows helper must finish cleanly')
  console.log(model+' identified the target window in the overview and clicked the correct blue control.')
} finally {clearTimeout(timer);if(helper.exitCode===null)helper.kill()}
