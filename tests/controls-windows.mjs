// Manual Windows regression, run from a non-elevated interactive desktop:
//   node tests/controls-windows.mjs
//   node tests/controls-windows.mjs --fixture-only   (no WindowLink coverage)
// TECHCODE_FIXTURE_WAIT=1 allows up to 90 s to bring the target to the front.
// Both windows and their contents are synthetic. Never log the system window
// list or screenshots, send global input, or target a window found by text alone.
import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createInterface} from 'node:readline'
import {setTimeout as wait} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {bridge,Computer,stopKey} from '../src/desktop.mjs'

// A separate process per window gives us two identical titles and buttons,
// independent GUI event counters, and a real cross-process Windows boundary.
const source=String.raw`
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

class CounterForm : Form {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd,int command);
  bool passive;
  protected override bool ShowWithoutActivation { get {return passive;} }
  [STAThread] public static void Main(string[] args) {
    SetProcessDPIAware();
    bool target=args[1]=="target";
    using(var f=new CounterForm())
    using(var timer=new Timer {Interval=12}) {
      f.Text=args[0];f.passive=!target;
      f.AutoScaleMode=AutoScaleMode.None;
      f.FormBorderStyle=FormBorderStyle.FixedSingle;
      // A hidden taskbar owner is not an independently leasable root window.
      f.ShowInTaskbar=true; f.TopMost=true;
      f.StartPosition=FormStartPosition.Manual; f.ClientSize=new Size(320,190);
      var screen=args.Length>2?Array.Find(Screen.AllScreens,s=>!s.Primary):Screen.PrimaryScreen;
      var area=screen.WorkingArea;
      f.Location=new Point(target?area.Left+18:area.Right-f.Width-18,area.Top+40);
      int clicks=0,rejected=0;
      var live=new Button {Text="Increment",Bounds=new Rectangle(14,36,138,40)};
      var off=new Button {Text="Unavailable",Enabled=false,Bounds=new Rectangle(165,36,138,40)};
      var tick=new CheckBox {Text="Include",Bounds=new Rectangle(14,82,134,32)};
      var count=new Label {Text="Count 0",Bounds=new Rectangle(165,82,140,32)};
      var edit=new TextBox {Text="SyntheticHiddenValue74",Bounds=new Rectangle(14,128,280,26)};
      live.Click+=(s,e)=>{count.Text="Count "+(++clicks);};
      off.Click+=(s,e)=>{rejected++;};
      f.Controls.AddRange(new Control[]{live,off,tick,count,edit});
      // Reflow after inspection. The button under the old point is a trap,
      // never the authorized target. Nothing outside this fixture is touched.
      Action<string> change=op=>{
        if(op=="move")f.Left+=360;
        else if(op=="screen"){
          var second=Array.Find(Screen.AllScreens,a=>!a.Primary);
          if(second==null)throw new InvalidOperationException();
          f.Location=new Point(second.WorkingArea.Left+60,second.WorkingArea.Top+100);
        }else if(op=="swap"||op=="ambiguous"){
          var first=live.Bounds;live.Bounds=off.Bounds;
          off.Bounds=first;off.Enabled=true;off.Text=op=="ambiguous"?live.Text:"Decoy";
        }else if(op=="covered"){
          off.Enabled=true;off.Text="Decoy";off.Bounds=live.Bounds;off.BringToFront();
        }else if(op=="popup"){
          var cover=new CounterForm{Text="Overlay",passive=true,FormBorderStyle=FormBorderStyle.None,
            TopMost=true,StartPosition=FormStartPosition.Manual,Bounds=f.RectangleToScreen(live.Bounds)};
          var trap=new Button{Text="Decoy",Dock=DockStyle.Fill};
          trap.Click+=(s,e)=>{rejected++;};
          cover.Controls.Add(trap);cover.Show(f);
        }else if(op=="replace"){
          var box=live.Bounds;live.Dispose();off.Bounds=box;off.Text="Increment";off.Enabled=true;
        }else if(op=="duplicate"){off.Enabled=true;off.Text="Increment";}
        else if(op=="rename")live.Text="Different";
        else if(op=="title")f.Text="Changed "+args[0];
        else if(op=="disabled")live.Enabled=false;
        else if(op=="state-changed")tick.Checked=true;
        else if(op!="state")throw new InvalidOperationException();
        if(op!="state")f.Update();
      };
      var json=new JavaScriptSerializer();
      Action reply=()=>Console.WriteLine(json.Serialize(new {clicks,rejected,ticked=tick.Checked,
          clean=edit.Text=="SyntheticHiddenValue74",target}));
      var input=Task.Run(()=>Console.ReadLine());
      timer.Tick+=(s,e)=>{
        if(!input.IsCompleted)return;
        string op=input.Result;
        if(op==null||op=="close"){f.Close();return;}
        change(op);
        reply();input=Task.Run(()=>Console.ReadLine());
      };
      f.Shown+=(s,e)=>{
        // Node hides the console at startup. Explicitly show just this form.
        ShowWindow(f.Handle,target?5:4);
        if(target)f.Activate();
        reply();timer.Start();
      };
      Application.Run(f);
    }
  }
}
`

function compile(directory,fixtureOnly){
  const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const script=[
    "$ErrorActionPreference='Stop'",
    fixtureOnly?'':"if([Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Run the real bridge test on a non-elevated interactive desktop.'}",
    "$src=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine()))",
    "Add-Type -TypeDefinition $src -ReferencedAssemblies System.Drawing,System.Windows.Forms,System.Web.Extensions -OutputType ConsoleApplication -OutputAssembly (Join-Path $pwd 'CounterProbe.exe')"
  ].join('\n')
  const result=spawnSync(ps,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {cwd:directory,windowsHide:true,timeout:18000,encoding:'utf8',input:Buffer.from(source).toString('base64')+'\n'})
  assert.equal(result.status,0,result.stderr||result.error?.message)
  return path.join(directory,'CounterProbe.exe')
}

function form(exe,label,role){
  const child=spawn(exe,[label,role,...(process.argv.includes('--secondary')?['secondary']:[])],{windowsHide:true,stdio:['pipe','pipe','inherit']})
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  const ended=once(child,'exit')
  child.stdin.on('error',()=>{}) // Lost pipes are surfaced by next() below.
  async function next(){
    const timeout=setTimeout(()=>child.kill(),5000)
    try{
      const {done,value}=await lines.next()
      assert(!done,'Synthetic form ended before replying')
      const row=JSON.parse(value)
      assert.equal(row.target,role==='target')
      assert.equal(row.clean,true)
      assert.equal(row.rejected,0)
      return row
    }finally{clearTimeout(timeout)}
  }
  return {pid:child.pid,ready:next,state:()=>{child.stdin.write('state\n');return next()},
    change:op=>{assert.match(op,/^[a-z-]+$/);child.stdin.write(op+'\n');return next()},
    async close(){
      child.stdin.end('close\n')
      const timer=setTimeout(()=>child.kill(),1500)
      try{await ended}finally{clearTimeout(timer)}
    }}
}

// Reusable by the Electron smoke test. Only the synthetic target is started;
// the caller selects its window and is responsible for closing it in finally.
export async function launchControlFixture(){
  assert.equal(process.platform,'win32')
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'control-probe-'))
  const label='Sample '+randomUUID().slice(0,8)
  let win,closed=false
  async function close(){
    if(closed)return
    closed=true
    try{await win?.close()}finally{fs.rmSync(directory,{recursive:true,force:true,maxRetries:4})}
  }
  try{
    win=form(compile(directory,true),label,'target')
    await win.ready()
    return {label,get pid(){return win.pid},state:()=>win.state(),change:op=>win.change(op),close,
      async reopen(){
        await win.close()
        win=form(path.join(directory,'CounterProbe.exe'),label,'target')
        return win.ready()
      }
    }
  }catch(e){await close();throw e}
}

export async function run(directory,fixtureOnly,host){
  const exe=compile(directory,fixtureOnly),label='Sample '+randomUUID().slice(0,8)
  const forms=[],keys=new Map(),cancelled=[],references=new Set()
  let helper,target,decoy
  const ids=new Map()
  const computer=new Computer({
    register:(key,fn)=>{keys.set(key,fn);return true},unregister:key=>keys.delete(key)
  },()=>{},id=>cancelled.push(id),lost=>{
    const wire=bridge(lost)
    // This test mixes raw observations with host actions on the same pipe.
    let stamp
    helper={stop:wire.stop,run(args,grant){
      if(args.op==='arm')stamp={...grant}
      return wire.run(args,stamp&&{...stamp,sequence:stamp.sequence++})
    }}
    return {stop:()=>helper.stop(),run:async (args,grant)=>{
      const result=await helper.run(args,grant)
      if(args.op!=='list')return result
      // Computer strips PIDs before exposing the choices. Match on both PID
      // and title before that step and never retain any unrelated row.
      const own=result.filter(r=>[target.pid,decoy.pid].includes(r.process)&&r.label===label)
      for(const item of own)ids.set(item.process,item.id)
      return own
    }}
  })
  try{
    decoy=form(exe,label,'decoy')
    forms.push(decoy);await decoy.ready()
    target=form(exe,label,'target')
    forms.push(target);await target.ready()
    const waitForFocus=process.env.TECHCODE_FIXTURE_WAIT==='1'
    if(waitForFocus)console.log(JSON.stringify({label,targetPid:target.pid,decoyPid:decoy.pid}))
    async function verify(clicks,ticked=false){
      const [a,b]=await Promise.all([target.state(),decoy.state()])
      assert.deepEqual([a.clicks,a.ticked,b.clicks,b.ticked],[clicks,ticked,0,false])
    }
    await verify(0)
    if(fixtureOnly){console.log('Two synthetic forms and independent counters ready. No native operations tested.');return}
    const rows=await computer.list()
    assert.equal(ids.size,2,'Missing fixture PID/title match')
    assert.equal(rows.length,2)
    const id=ids.get(target.pid)
    assert.notEqual(id,ids.get(decoy.pid))
    const scope={project:directory,chat:null,mode:'review',access:'full',provider:'local',model:'fixture'}
    const screenTest=process.argv.includes('--screen')
    if(screenTest){
      if(host){host.show();host.focus()}
      const display=(await computer.monitors()).find(m=>m.primary!==process.argv.includes('--secondary'))
      assert(display&&rows.every(w=>w.fitsScreen&&w.monitor===display.id))
      await computer.select({id,ids:[id,ids.get(decoy.pid)],controlsDisplay:display.id},scope,()=>true,false,host?.getNativeWindowHandle().readUInt32LE(0).toString())
    }else await computer.select({id,auto:false},scope,()=>true)
    const link=computer.verify(computer.state().computerActive.token,scope)
    computer.attach(link,{id:'probe',turns:[{id:'round'}]})
    const ctx={...scope,chatId:'probe',id:'round',signal:new AbortController().signal}
    if(screenTest){
      if(host){host.minimize();await wait(250);host.restore();host.focus();await wait(300)}
      const act=args=>computer.control(ctx,args,async()=>true)
      await assert.rejects(act({op:'see',window:0}),/仅能使用控件/)
      const find=async window=>{
        await act({op:'inspect',window})
        return [...link.controls.values()].find(row=>row.name==='Increment').ref
      }
      const stale=await find(2)
      await find(1)
      await assert.rejects(act({op:'activate',ref:stale}))
      for(let i=1;i<=3;i++){
        await find(2)
        if(!host){await find(1);await act({op:'focus'})}
        await act({op:'activate',ref:await find(1)})
        await verify(i)
      }
      keys.get('Escape')()
      await assert.rejects(act({op:'inspect',window:1}))
      await verify(3)
      console.log('Screen controls: 3 clicks, 0 decoy, stale ref blocked, simulated Escape revoked')
      return
    }
    const see=async()=>{
      const shot=await helper.run({op:'see',window:1})
      assert(shot.jpeg?.startsWith('/9j/'))
      return shot
    }
    if(!(await see()).foreground){
      if(waitForFocus){
        const deadline=performance.now()+90000
        console.log('Waiting for target foreground; no input dispatched.')
        while(performance.now()<deadline){
          await wait(500)
          if((await see()).foreground)break
        }
      }else await helper.run({op:'focus'})
      assert((await see()).foreground,'Fixture could not take foreground. No input sent.')
    }
    function snapshot(value){
      assert(!value.blocked,value.blocked)
      assert.equal(value.foreground,true)
      assert(value.monitor&&Array.isArray(value.controls))
      assert(!JSON.stringify(value).includes('SyntheticHiddenValue74'),'Edit text leaked')
      assert(!value.jpeg,'Control snapshots must not include pixels')
      for(const row of value.controls){
        assert(Number.isSafeInteger(row.ref)&&row.ref>0&&!references.has(row.ref),'Duplicate or invalid reference')
        references.add(row.ref)
        assert.equal(typeof row.enabled,'boolean')
        assert.equal(typeof row.name,'string')
      }
      const find=(role,name)=>{
        const found=value.controls.filter(c=>c.role===role&&(!name||c.name===name))
        assert.equal(found.length,1,'Missing or ambiguous '+role+' '+(name||''))
        return found[0]
      }
      const live=find('button','Increment'),off=find('button','Unavailable'),tick=find('checkbox','Include')
      find('edit')
      assert(live.enabled&&!off.enabled)
      return {live,off,tick}
    }
    const inspect=async()=>snapshot(await helper.run({op:'inspect',window:1}))
    const activate=ref=>helper.run({op:'activate',ref})
    const blocked=async ref=>{
      const result=await activate(ref)
      assert(typeof result.blocked==='string'&&result.blocked.trim().length,'Unsafe activation was not blocked')
    }
    const stale=(await inspect()).live.ref
    await inspect()
    await blocked(stale)
    await blocked((await inspect()).off.ref)
    await verify(0)
    let screen=await inspect()
    assert.equal(screen.tick.checked,false)
    const latency=[],pixelLatency=[]
    let clicks=0
    for(let i=0;i<6;i++){
      const now=performance.now(),ref=screen.live.ref
      screen=snapshot(await activate(ref))
      latency.push(performance.now()-now)
      await verify(++clicks)
    }
    screen=snapshot(await activate(screen.tick.ref))
    assert.equal(screen.tick.checked,true)
    await verify(clicks,true)
    const old=screen.live.ref
    for(let i=0;i<3;i++){
      const now=performance.now(),shot=await see()
      assert.equal(shot.foreground,true)
      assert.equal(await helper.run({op:'click',x:Math.round(shot.width*83/320),y:Math.round(shot.height*56/190)}),true)
      await see()
      pixelLatency.push(performance.now()-now)
      await verify(++clicks,true)
    }
    await blocked(old)
    await verify(clicks,true)
    // Fire the registered stop callback while a real operation awaits approval.
    // No global shortcut or physical key event is sent.
    const modelText=await computer.control(ctx,{op:'inspect'},async()=>true)
    assert.match(modelText,/Increment/)
    assert(!modelText.includes('SyntheticHiddenValue74'))
    const pending=[...link.controls.values()].find(row=>row.name==='Increment')
    assert(pending?.enabled)
    let asked=false
    await assert.rejects(computer.control(ctx,{op:'activate',ref:pending.ref},async()=>{
      asked=true;keys.get(process.argv.includes('--escape')?'Escape':stopKey)();return true
    }))
    assert(asked);assert.equal(keys.size,0);assert.deepEqual(cancelled,['probe'])
    await assert.rejects(helper.run({op:'activate',ref:pending.ref}))
    await wait(350)
    await verify(clicks,true)
    const ms=values=>values.map(v=>Math.round(v*10)/10)
    console.log(JSON.stringify({clicks,decoyClicks:0,checked:true,refs:references.size,staleBlocked:true,
      disabledBlocked:true,lateApprovalBlocked:true,activateWithSnapshotMs:ms(latency),seeClickSeeMs:ms(pixelLatency)}))
  }finally{
    computer.stop()
    await Promise.all(forms.map(f=>f.close()))
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.platform==='win32'){
    const directory=fs.mkdtempSync(path.join(os.tmpdir(),'control-probe-'))
    try{await run(directory,process.argv.includes('--fixture-only'))}
    finally{fs.rmSync(directory,{recursive:true,force:true,maxRetries:4})}
  }else console.log('Windows interactive desktop required. No controls tested.')
}
