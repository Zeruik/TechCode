import test from 'node:test'
import assert from 'node:assert/strict'
import {Computer,command,stopKey} from '../src/desktop.mjs'
import {execute} from '../src/actions.mjs'

const scope={chat:null,project:'mock',model:'test-model',provider:'local',mode:'review',access:'full'}
async function prepare(auto=true,multi=false,vision=true,guide=false,notify=()=>{}){
  const ops=[],cancel=[],shortcuts=new Map()
  const helper={run:async args=>{
    ops.push(args)
    if(args.op==='list')return [{id:'own',process:process.pid},{id:'fake',label:'sample',app:'test'},...(multi?[{id:'second',label:'other',app:'reference',monitor:'DISPLAY2'}]:[])]
    if(args.op==='see')return {width:20,height:80,jpeg:'/9j/mock'}
    return true
  },stop:()=>ops.push('stop')}
  const control=new Computer({register:(key,cb)=>{shortcuts.set(key,cb);return true},unregister:key=>shortcuts.delete(key)},
    notify,id=>cancel.push(id),()=>helper)
  const rows=await control.list()
  assert.equal(rows.length,multi?2:1)
  await control.select({id:'fake',guide,ids:multi?['fake','second']:undefined,auto},scope,()=>true,vision)
  const token=control.state().computerActive.token
  assert.throws(()=>control.verify(token,{...scope,chat:'other'}))
  assert.throws(()=>control.verify(token,scope,true))
  control.attach(control.verify(token,scope),{id:'chat',turns:[{id:'turn'}]})
  assert.throws(()=>control.verify(token,scope))
  const c={mode:'review',model:scope.model,provider:scope.provider,id:'turn',chatId:'chat',allowFull:()=>true,signal:new AbortController().signal}
  return {ops,control,c,shortcuts,cancel}
}
test('guidance refuses input, focus, screenshots, hotkeys and window layout even with full access',async()=>{
  const {control,c,ops,shortcuts,cancel}=await prepare(true,false,true,true)
  const ask=()=>assert.fail('should not offer a blocked operation')
  assert.equal(control.link.vision,false)
  assert.equal(ops.find(op=>op.op==='arm').guide,true)
  for(const command of [{op:'see'},{op:'focus'},{op:'activate',ref:1},{op:'type',text:'a'},
    {op:'click',x:1,y:1},{op:'key',key:'Enter'},{op:'shortcut',key:'ctrl+s'},{op:'maximize'}])
    await assert.rejects(control.control(c,command,ask),/连接模式/)
  assert.deepEqual(ops.map(o=>o.op),['list','arm'])
  shortcuts.get(stopKey)()
  assert.deepEqual(cancel,['chat'])
  assert(!control.link)
})
test('computer actions contain only bounded window-local arguments',()=>{
  for(const bad of [{op:'choose'},{op:'type',text:'bad\ntext'},{op:'key',key:'Win+R'},{op:'key',key:['Enter']},
    {op:'key',key:'constructor'},{op:'click',x:12.1,y:0},{op:'wheel',x:0,y:0,direction:'left'}])
    assert.throws(()=>command(bad))
  assert.deepEqual(command({op:'click',x:750,y:420,coordinates:'normalized1000'},{width:600,height:280}),{op:'click',x:449,y:117})
  assert.throws(()=>command({op:'click',x:1001,y:0,coordinates:'normalized1000'},{width:600,height:280}))
  assert.deepEqual(command({op:'click',x:2,y:5,target:'other'}),{op:'click',x:2,y:5})
})
test('only the armed lead and current turn can request a frame or control the fixture',async()=>{
  const {c,control,ops,shortcuts,cancel}=await prepare()
  try{
    for(const patch of [{worker:{}},{timer:true},{plan:true},{mode:'read'},{chatId:'another'},{id:'new'},{model:'other'},{provider:'other'}])
      await assert.rejects(execute({...c,computer:control,...patch},{name:'Computer',input:{op:'see'}}))
    assert.equal(ops.length,2)
    const click={op:'click',x:2,y:2},see={op:'see'}
    const auto=(_s,_patch,a)=>assert.equal(a,true)
    await assert.rejects(control.control(c,click,auto))
    assert.equal((await control.control(c,see,auto)).jpeg,'/9j/mock')
    await assert.rejects(control.control(c,{...click,x:20},auto))
    await control.control(c,click,auto)
    await assert.rejects(control.control(c,click,auto))
    await assert.rejects(control.control(c,see,()=>shortcuts.get(stopKey)()))
    assert.equal(ops.at(-1),'stop')
    assert.equal(shortcuts.size,0)
    assert.deepEqual(cancel,['chat'])
  }finally{control.stop()}
})
test('full access alone never grants permission to see the selected window',async()=>{
  const {control,ops,c}=await prepare(false)
  try{
    await assert.rejects(control.control(c,{op:'see'},(_s,_p,a)=>{assert.equal(a,false);throw Error('no')}),/no/)
    assert.ok(!control.link&&!ops.some(x=>x.op==='see'))
  }finally{control.stop()}
})

test('overview and window changes require a new target-specific frame before input',async()=>{
  const {control,c,ops}=await prepare(true,true)
  const ask=()=>true
  try{
    await control.control(c,{op:'see',window:0},ask)
    await assert.rejects(control.control(c,{op:'click',x:1,y:1},ask))
    await control.control(c,{op:'see',window:2},ask)
    await assert.rejects(control.control(c,{op:'click',x:1,y:1,window:1},ask))
    await assert.rejects(control.control(c,{op:'see',window:3},ask))
    await control.control(c,{op:'move',x:1,y:1,window:2},ask)
    assert.deepEqual(ops.at(-1),{op:'move',x:1,y:1})
  }finally{control.stop()}
})

function addControls(control){
  const d=control.link,orig=d.helper.run
  let ref=0
  d.helper.run=async cmd=>{
    const value=await orig(cmd)
    if(!['inspect','activate'].includes(cmd.op))return value
    return {foreground:true,controls:[
      {ref:++ref,role:'checkbox',name:'核对',enabled:true,checked:cmd.op==='activate'},
      {ref:++ref,role:'button',name:'禁用',enabled:false},
      {ref:++ref,role:'edit',name:'输入框',enabled:true,value:'not public',focused:true},
      {ref:++ref,role:'unknown',name:'not public',enabled:true},
      {ref:++ref,role:'button',name:'没有焦点',enabled:true,actionable:false}
    ]}
  }
}
test('semantic controls use single-use window-specific refs, check approval and read back once',async()=>{
  const {control,c,ops}=await prepare(true,true)
  try{
    addControls(control)
    const ask=(s,_,auto)=>{assert(auto);return true}
    const run=input=>control.control(c,input,ask)
    const activate=ref=>run({op:'activate',ref})
    const list=await run({op:'inspect',window:2})
    assert.match(list,/unchecked/)
    assert.doesNotMatch(list,/not public/)
    for(const ref of [2,4,5,'1',null,0,0.1,-1,Number.MAX_VALUE])await assert.rejects(activate(ref))
    await assert.rejects(run({op:'activate',window:1,ref:1}))
    await assert.rejects(run({op:'click',x:1,y:1}))
    await assert.rejects(run({op:'type',text:'text'}))
    assert.match(await control.control(c,{op:'activate',ref:1,hostPid:123,x:1},summary=>assert.match(summary,/reference.*核对/)),/"checked"/)
    assert.deepEqual(ops.at(-1),{op:'activate',ref:1})
    await assert.rejects(activate(1))
    await run({op:'see'})
    await assert.rejects(activate(6))
    await run({op:'inspect',window:1})
    await run({op:'inspect',window:2})
    await assert.rejects(activate(11))
    assert.equal(ops.filter(x=>x.op==='activate').length,1)
    await activate(18)
    await run({op:'type',text:'Hello'})
    await assert.rejects(run({op:'type',text:'again'}))
  }finally{control.stop()}
})
test('text models can use named controls, never a screenshot or pixel fallback',async()=>{
  const {control,c,ops}=await prepare(false,false,false)
  try{
    addControls(control)
    const go=input=>control.control(c,input,(_,p,auto)=>assert.equal(auto,false))
    await go({op:'inspect'})
    for(const op of ['see','move','wheel','click'])await assert.rejects(go({op,x:1,y:1,direction:'up'}),/仅能使用控件/)
    await go({op:'activate',ref:1})
    assert.deepEqual(ops.map(x=>x.op),['list','arm','inspect','activate'])
  }finally{control.stop()}
})
test('a second request and a late reply cannot dispatch while approval is pending or revoked',async()=>{
  const {control,c,ops,shortcuts}=await prepare(false)
  try{
    addControls(control)
    await control.control(c,{op:'inspect'},()=>true)
    let resume
    const pending=control.control(c,{op:'activate',ref:1},()=>new Promise(done=>resume=done))
    await assert.rejects(control.control(c,{op:'inspect'},()=>true),/上一个窗口/)
    shortcuts.get(stopKey)()
    resume(true)
    await assert.rejects(pending)
    assert(!ops.some(x=>x.op==='activate'))
  }finally{control.stop()}
})

test('window gestures only accept bounded, scoped arguments and an allowlisted key chord',()=>{
  const frame={width:641,height:481}
  assert.deepEqual(command({op:'drag',coordinates:'normalized1000',x:0,y:0,toX:500,toY:1000},frame),
    {op:'drag',x:0,y:0,toX:320,toY:480})
  assert.deepEqual(command({op:'shortcut',key:'Ctrl+Shift+Z'}),{op:'shortcut',code:90,modifier:'ctrlShift'})
  assert.deepEqual(command({op:'wheel',x:3,y:4,direction:'up',steps:4}),{op:'wheel',x:3,y:4,delta:480})
  assert.deepEqual(command({op:'moveWindow',dx:-100,dy:32,handle:7}),{op:'moveWindow',dx:-100,dy:32})
  for(const bad of [
    {op:'shortcut',key:'Alt+F4'},{op:'shortcut',key:'Ctrl+V'},{op:'shortcut',key:'Win+R'},
    {op:'shortcut',key:'constructor'},{op:'shortcut',key:['Ctrl+A']},{op:'shortcut',code:65,modifier:'ctrl'},
    {op:'resizeWindow',width:8192,height:8192},{op:'resizeWindow',width:0,height:50},{op:'moveWindow',dx:20000,dy:1},
    {op:'drag',x:3,y:7,toX:3,toY:7},{op:'drag',x:3,y:0,toX:1,toY:1001,coordinates:'normalized1000'},
    {op:'wheel',x:0,y:0,direction:'up',steps:11},{op:'rightClick',x:-1,y:1}
  ])assert.throws(()=>command(bad,frame))
})
test('window geometry is observed, not supplied by the caller, and consumed on each action',async()=>{
  const {control,ops,c}=await prepare(true,true,false)
  const d=control.link,orig=d.helper.run
  const layout={left:-1600,top:18,width:600,height:300,maximized:false,monitor:'second'}
  d.helper.run=async cmd=>{
    await orig(cmd)
    if(cmd.op==='inspect')return {controls:[],layout,foreground:true}
    return {...layout,left:-1530}
  }
  const run=args=>control.control(c,args,()=>true)
  try{
    const move={op:'moveWindow',dx:70,dy:0,observed:{left:20}}
    await assert.rejects(run(move))
    await run({op:'inspect',window:2})
    await assert.rejects(run({...move,window:1}))
    await assert.rejects(run({op:'drag',x:1,y:2,toX:3,toY:4}))
    assert.match(await run(move),/-1530/)
    assert.deepEqual(ops.at(-1).observed,layout)
    await assert.rejects(run({op:'maximize'}))
  }finally{control.stop()}
})
test('drag endpoints are bounded, and save and clipboard replacement keep explicit approval',async()=>{
  const {control,c,ops}=await prepare(true)
  const run=(args,auto)=>control.control(c,args,(_,p,a)=>assert.equal(a,auto))
  try{
    await run({op:'see'},true)
    await assert.rejects(run({op:'drag',x:1,y:1,toX:20,toY:3},true))
    assert.equal(ops.at(-1).op,'see')
    await run({op:'drag',x:1,y:1,toX:19,toY:3},true)
    for(const key of ['Ctrl+C','Ctrl+S','Ctrl+A']){
      await run({op:'see'},true)
      await run({op:'shortcut',key},key==='Ctrl+A')
    }
  }finally{control.stop()}
})

test('one explicitly selected monitor is overview-only, refreshed picker IDs expire, full control is scoped',async()=>{
  let count=0,helpers=0,arm
  const screen={id:'test',x:-200,y:0,width:200,height:100}
  const control=new Computer({register:()=>true,unregister(){}},()=>{},()=>{},()=>{
    helpers++
    return {stop(){},run:async cmd=>{
      if(cmd.op==='list')return [{id:'w'+(++count),label:'Probe',monitor:screen.id,app:'sample',windowKey:'private'}]
      if(cmd.op==='monitors')return [screen]
      if(cmd.op==='arm'){arm=cmd;return true}
      if(cmd.op==='see')return {screen,windows:[],monitor:'test',jpeg:'/9j/mock',width:150,height:90}
      throw Error('unexpected input')
    }}
  })
  const c={mode:'review',model:scope.model,provider:scope.provider,id:'turn',chatId:'chat',allowFull:()=>true,signal:new AbortController().signal}
  const allowed=async(text,patch,auto)=>{assert.equal(auto,true);assert.match(text,/整屏/)}
  try{
    assert.equal((await control.list())[0].windowKey,undefined)
    await control.monitors()
    assert.equal((await control.list(true))[0].windowKey,'private')
    assert.equal(helpers,1)
    const select=(id,monitor,vision=true)=>control.select({id,monitor},scope,()=>true,vision)
    await assert.rejects(select('w1',undefined))
    await assert.rejects(select('w2','test'))
    await control.monitors()
    await assert.rejects(select('w2','other'))
    await assert.rejects(select('w2','test',false))
    await select('w2','test')
    assert.equal(arm.monitor,'test')
    control.attach(control.link,{id:'chat',turns:[{id:'turn'}]})
    assert.match((await control.control(c,{op:'see',window:0},allowed)).text,/整屏概览/)
    await assert.rejects(control.control(c,{op:'click',x:4,y:8},allowed),/先获取/)
  }finally{control.stop()}
})

test('Esc revokes the lease before late approval, past callbacks cannot stop a new grant',async t=>{
  const {control,ops,c,shortcuts,cancel}=await prepare(false)
  t.after(()=>control.stop())
  const cancelLease=shortcuts.get('Escape')
  assert.equal(typeof cancelLease,'function')
  assert.equal(control.state().computerActive.stopKey,'Esc')
  assert.equal(ops[1].escape,true)
  await control.control(c,{op:'see'},async()=>{})
  let allow
  const hanging=control.control(c,{op:'click',x:1,y:3},()=>new Promise(r=>{allow=r}))
  assert.equal(control.state().computerActive.phase,'waiting')
  cancelLease()
  allow()
  await assert.rejects(hanging,/仅能操作/)
  assert.equal(ops.some(op=>op.op==='click'),false)
  assert.deepEqual(cancel,['chat'])
  assert.equal(shortcuts.size,0)
  await control.list()
  cancelLease()
  assert(control.link?.rows)
  assert.equal(cancel.length,1)
  assert.throws(()=>command({op:'key',key:'Escape'}))
})
test('Escape collision leaves it with its owner and labels only the available emergency stop',async t=>{
  const owned=new Set(),seen=[]
  const control=new Computer({
    register(key){if(key==='Escape')return false;owned.add(key);return true},
    unregister(key){assert.equal(owned.delete(key),true)}
  },()=>{},()=>{},()=>({run:async q=>{seen.push(q);return q.op==='list'?[{id:'demo',app:'Fixture',label:'One'}]:true},stop(){throw Error('already closed')}}))
  t.after(()=>control.stop())
  await control.list()
  await control.select({id:'demo'},scope,()=>true)
  assert.equal(seen[1].escape,false)
  assert.equal(control.state().computerActive.stopKey,stopKey)
  assert.deepEqual([...owned],[stopKey])
  control.stop(true)
  assert.equal(owned.size,0)
})
test('Time is refreshed on confirmed user-window actions, never by a stale timer or a denied call',async t=>{
  const {control,c}=await prepare(true,true)
  t.after(()=>control.stop())
  const lease=control.link.timer
  await assert.rejects(control.control(c,{op:'see',window:3},()=>{}))
  assert.equal(control.link.timer,lease)
  await control.control(c,{op:'see',window:2},()=>{})
  assert.notEqual(control.link.timer,lease)
  assert.equal(control.state().computerActive.target,2)
  assert.equal(control.state().computerActive.phase,'connected')
})

test('A delayed send result cannot hide an approval or resurrect a revoked Computer token',async t=>{
  const {reconcileWindowState:merge}=await import('../src/companion-state.mjs')
  const {control,c,shortcuts}=await prepare(false)
  t.after(()=>control.stop())
  const first=control.state()
  let stamp
  await assert.rejects(control.control(c,{op:'see'},async()=>{
    stamp=control.state()
    shortcuts.get('Escape')()
  }))
  const last=control.state()
  assert.equal(merge(stamp,{...first,name:'New chat'}).computerActive.phase,'waiting')
  assert.equal(merge(last,{...first,name:'New chat'}).name,'New chat')
  assert(!merge(last,prev=>({...prev,...stamp})).computerActive)
  assert(last.computerRevision>stamp.computerRevision&&stamp.computerRevision>first.computerRevision)
})

test('Fast approval and answer events can overtake send or permission without leaking across conversations',async()=>{
  const {reconcileWindowState:reduce}=await import('../src/companion-state.mjs')
  const snapshot={taskSeq:3,chat:'alpha',current:{turns:[{id:'fast',status:'running'}]},pending:[]}
  const pending={type:'turn',taskSeq:4,chatId:'alpha',turn:{id:'fast',status:'running'},pending:[{callId:'inspect'}]}
  let current=reduce({chat:null,taskSeq:2},pending)
  assert(!current.pending?.length)
  current=reduce(current,snapshot)
  assert.equal(current.pending?.[0]?.callId,'inspect')
  current=reduce(current,{...pending,taskSeq:5,pending:[],turn:{id:'fast',status:'stopped'}})
  assert.equal(reduce(current,{...snapshot,taskSeq:4,pending:pending.pending}).pending.length,0)
  assert.equal(reduce(current,pending).current.turns[0].status,'stopped')
  const other={chat:'beta',taskSeq:6,current:{turns:[{id:'fast',status:'running'}]},pending:[]}
  assert.equal(reduce(reduce(current,other),pending).pending.length,0)
  assert.equal(reduce(reduce({chat:null,taskSeq:2},pending),{...snapshot,current:{turns:[{id:'different'}]}}).pending.length,0)
})

test('screen discovery keeps control-only access within one display even with a vision model',async()=>{
  const commands=[]
  const computer=new Computer({register:()=>true,unregister(){}},()=>{},()=>{},()=>({
    stop(){},async run(cmd){
      commands.push(cmd)
      if(cmd.op==='list')return ['a','b','cross'].map(id=>({id,label:'sample',app:'probe',monitor:id==='b'?'right':'left',fitsScreen:id!=='cross'}))
      if(cmd.op==='monitors')return [{id:'left'},{id:'right'}]
      if(cmd.op==='arm')return true
      throw Error('unexpected operation')
    }
  }))
  try{
    await computer.list()
    await computer.monitors()
    const enroll=extra=>computer.select({id:'a',controlsDisplay:'left',...extra},scope,()=>true,true)
    for(const invalid of [{ids:['a','cross']},{ids:['a','b']},{monitor:'left'},{guide:true},{controlsDisplay:'right'}])
      await assert.rejects(enroll(invalid))
    await enroll({})
    assert.equal(commands.at(-1).monitor,'left')
    assert.equal(computer.link.vision,false)
    computer.attach(computer.link,{id:'chat',turns:[{id:'turn'}]})
    const c={...scope,id:'turn',chatId:'chat',allowFull:()=>true,signal:new AbortController().signal}
    await assert.rejects(computer.control(c,{op:'see'},async()=>true),/仅能使用控件/)
    assert.deepEqual(commands.map(cmd=>cmd.op),['list','monitors','arm'])
  }finally{computer.stop()}
})

test('automatic named control binds button, order, single dispatch and live access',async()=>{
  const calls=[]
  let access=true
  const control=new Computer({register:()=>true,unregister(){}},()=>{},()=>{},()=>({
    stop(){},async run(cmd){
      if(cmd.op==='list')return ['A','B'].map(id=>({id,label:id,app:id}))
      if(cmd.op==='arm')return true
      calls.push(cmd.op)
      return {foreground:true,controls:['First','Second','Wrong'].map((name,index)=>({name,ref:index+1,role:'button',enabled:true}))}
    }
  }))
  try{
    await control.list()
    await control.select({id:'A',ids:['A','B'],named:{buttons:['First','Second']}},{...scope,access:'auto'},()=>true,false)
    control.attach(control.link,{id:'chat',turns:[{id:'turn'}]})
    const ctx={...scope,id:'turn',chatId:'chat',signal:new AbortController().signal,allowNamed:()=>access}
    const go=args=>control.control(ctx,args,async(s,p,auto)=>assert.equal(auto,true))
    await go({op:'inspect',window:2})
    await assert.rejects(go({op:'activate',ref:2}))
    await go({op:'inspect',window:1})
    await assert.rejects(go({op:'activate',ref:3}))
    await assert.rejects(go({op:'see'}))
    await go({op:'activate',ref:1})
    await assert.rejects(go({op:'activate',ref:1}))
    await go({op:'inspect',window:2})
    access=false
    await assert.rejects(go({op:'activate',ref:2}))
    assert.deepEqual(calls,['inspect','inspect','activate','inspect'])
  }finally{control.stop()}
})

test('phone must be enabled by desktop and can never inject an action', async t=>{
  const {control,c,ops,cancel}=await prepare(false)
  t.after(()=>control.stop())
  const peer='paired'
  const get=()=>control.sharedProgress(peer,c.chatId,c.id)
  assert.equal(get(),undefined)
  control.link.windowPeer=peer
  assert.equal(control.sharedProgress(peer,'other',c.id),undefined)
  assert.equal(control.sharedProgress(peer,c.chatId,'late'),undefined)
  const send=action=>control.phoneRequest(peer,c.chatId,c.id,get().lease,action)
  assert.throws(()=>send('click'))
  let allow
  const pending=control.control(c,{op:'see'},()=>new Promise(resolve=>allow=resolve))
  assert.equal(get().reminded,false)
  send('remind')
  assert.equal(get().reminded,true)
  assert.throws(()=>send('remind'))
  send('stop')
  allow()
  await assert.rejects(pending)
  assert.equal(get(),undefined)
  assert.deepEqual(cancel,['chat'])
  assert.equal(ops.some(r=>r.op==='see'),false)
})

test('control lease respects monotonic expiry, single-use evidence and late replies',async()=>{
  const {controlLease}=await import('../src/control-lease.mjs')
  let wall=100000,mono=100
  const l=controlLease(1,()=>wall,()=>mono)
  assert.throws(()=>controlLease(99))
  const read=l.begin(1,true,null,false)
  l.finish(read,true)
  const seen=l.observation
  assert.throws(()=>l.checkView(seen,2))
  const stamp=l.begin(1,false,seen,true)
  assert.throws(()=>l.begin(1,false,seen,true))
  l.finish(stamp,true)
  assert.throws(()=>l.finish(stamp,true))
  mono+=30001;wall-=90000
  assert.throws(()=>l.checkView(l.observation,1))
  assert.ok(l.left()<=29999)
  const late=l.begin(1,true,null,false)
  mono+=30000
  assert.throws(()=>l.finish(late,true))
  assert.equal(l.left(),0)
})

test('arm rejects a foreground conflict or malformed reply, releases both hotkeys and does not retry',async()=>{
  for(const reply of [{blocked:'foreground'},{ok:true},null]){
    const keys=new Set(),ops=[]
    const helper={run:async a=>{
      ops.push(a.op)
      return a.op==='list'?[{id:'one',label:'test',app:'demo'}]:reply
    },stop:()=>ops.push('stop')}
    const c=new Computer({register:key=>{keys.add(key);return true},unregister:key=>keys.delete(key)},()=>{},assert.fail,()=>helper)
    await c.list()
    await assert.rejects(c.select({id:'one'},scope,()=>true),reply?.blocked?/前台/:/窗口不可用/)
    assert.equal(keys.size,0)
    assert.deepEqual(ops,['list','arm','stop'])
    assert.ok(!c.state().computerActive)
  }
})

test('phone stop during dispatch preserves committed effects and rejects queued work and late answers',async t=>{
  const {TaskPort}=await import('../src/task-port.mjs')
  const {TaskLedger}=await import('../src/task-ledger.mjs')
  const {unverified}=await import('../src/control-lease.mjs')
  const {randomUUID}=await import('node:crypto')
  const order=[],effects=[],messages=[]
  const {control,c,cancel,shortcuts}=await prepare(true,false,true,false,m=>{if(m)messages.push(m)})
  const ledger=new TaskLedger(':memory:')
  t.after(()=>{control.stop();ledger.close()})
  const root=process.cwd(),turn={id:c.id,mode:'review',status:'running',items:[],prompt:'sample'}
  const chat={id:c.chatId,project:root,provider:'local',turns:[turn],options:{mode:'review'}}
  const store={prefs:{projects:[root]},history:new Map([[chat.id,chat]]),get:()=>chat}
  const device='paired'
  const port=new TaskPort({store,root,ledger,device,control:true,trustedPhone:true,
    valid:()=>true,jobs:{get:()=>({chat})}})
  port.computer=control
  port.windowPeer=()=>device
  control.link.windowPeer=device
  const call=(op,args={})=>port.handle({op,device,v:1,project:port.project,thread:chat.id,...args})
  const history=()=>call('thread.history')
  const auto=(_s,_patch,ok)=>assert.equal(ok,true)
  const run=input=>control.control(c,input,auto)
  const helper=control.link.helper,original=helper.run
  let acknowledge,entered
  const started=new Promise(resolve=>{entered=resolve})
  const delayed=new Promise(resolve=>{acknowledge=resolve})
  helper.run=async(cmd,stamp)=>{
    order.push('dispatch '+cmd.op)
    if(cmd.op!=='click')return original(cmd,stamp)
    effects.push(cmd.x)
    order.push('commit '+cmd.x)
    if(cmd.x===2){entered();return delayed}
    return true
  }
  await run({op:'see'})
  await run({op:'click',x:1,y:2})
  order.push('ack 1')
  await run({op:'see'})
  const h=history(),ticket=h.phone.coDrive.ticket
  const stop={turn:c.id,revision:h.revision,ticket,id:randomUUID()}
  const pending=run({op:'click',x:2,y:2})
  await Promise.race([started,pending])
  // Queue a fresh observation, then input. Even the observation must not reach the helper.
  const next=pending.then(()=>{},()=>{}).then(async()=>{
    await run({op:'see'})
    await run({op:'click',x:3,y:2})
  })
  order.push('queue 3')
  assert.deepEqual(effects,[1,2])
  assert.equal(history().phone.coDrive.phase,'controlling')
  assert.equal(history().phone.coDrive.ticket,ticket)
  assert.equal(call('window.stop',stop).accepted,true)
  order.push('stop accepted')
  assert.equal(messages.at(-1),unverified)
  assert.equal(control.link,null)
  assert.equal(shortcuts.size,0)
  assert.equal(call('window.stop',stop).duplicate,true)
  assert.throws(()=>call('window.stop',{...stop,id:randomUUID()}))
  order.push('late ack 2')
  acknowledge(true)
  await Promise.all([assert.rejects(pending),assert.rejects(next)])
  assert.deepEqual(cancel,[chat.id])
  assert.deepEqual(effects,[1,2])
  assert.equal(messages.at(-1),unverified)
  assert.deepEqual(order,['dispatch see','dispatch click','commit 1','ack 1','dispatch see',
    'dispatch click','commit 2','queue 3','stop accepted','late ack 2'])
  t.diagnostic(order.join(' -> '))
})

test('an already drawn phone offer cannot silently switch between two paired sessions',async()=>{
  const {control}=await prepare()
  try{
    let peer='first'
    control.phoneOffer=()=>peer
    const offer=()=>control.state().computerActive.phoneOffer
    const first=offer()
    assert.ok(first)
    assert.equal(offer(),first)
    peer='second'
    assert.throws(()=>control.shareWithPhone(first),/失效/)
    assert.ok(!control.link.windowPeer)
    const second=offer()
    assert.ok(second&&second!==first)
    peer=null
    assert.equal(offer(),undefined)
    peer='second'
    assert.throws(()=>control.shareWithPhone(second))
    const fresh=offer()
    assert.ok(fresh&&fresh!==second)
    control.shareWithPhone(fresh)
    assert.equal(control.link.windowPeer,peer)
    assert.equal(offer(),undefined)
    assert.throws(()=>control.shareWithPhone(fresh))
  }finally{control.stop()}
})
