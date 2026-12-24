import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compileFunction} from 'node:vm'
import {registerHooks} from 'node:module'
import path from 'node:path'
import {parse} from '@babel/parser'
import {ordinaryWrite} from '../src/ordinary-write.mjs'
import {fullConsent} from '../src/full-consent.mjs'
import {execute} from '../src/actions.mjs'

// Exercise the actual IPC action branches without running Electron's startup,
// touching real preferences or opening a desktop session.
const source=readFileSync(new URL('../src/main.mjs',import.meta.url),'utf8')
const handlers=parse(source,{sourceType:'module'}).program.body.filter(node=>
  node.type==='FunctionDeclaration'&&['action','applyLiveFullAccess','revokeLiveAccess'].includes(node.id.name)
).map(node=>source.slice(node.start,node.end)).join('\n')

function fixture({computer,web,companion}={}){
  const project=path.resolve('project'),linked=path.resolve('linked')
  const prefs={chat:'one',project,provider:'local',models:{local:'demo'},mode:'review',access:'ask',folders:{[project]:[linked]}}
  const turn={id:'turn',mode:'review',access:'ask',model:'demo'}
  const chat={id:prefs.chat,provider:prefs.provider,project,turns:[turn],options:{mode:'review',access:'ask'}}
  const pending=new Map(),entry={chat,roots:[project,linked],job:{pending}}
  const store={prefs,save(){},change(data){this.prefs={...this.prefs,...data}},rememberOptions(c){
    c.options={mode:this.prefs.mode,access:this.prefs.access,fullGrant:this.prefs.fullGrant}
  }}
  const ask=question=>new Promise(resolve=>pending.set(question,{
    question,answer:yes=>{pending.delete(question);resolve(yes)}
  }))
  const revoked=[]
  const jobs={get:id=>id===chat.id?entry:undefined,clearPhoneGrants:(device,id)=>revoked.push({device,id})}
  const deps={store,jobs,path,companion,fullConsent,ordinaryWrite,computer:computer||{},web:web||{revoke(){}},
    view:()=>store.prefs,state:()=>store.prefs,guard:fn=>fn(),modes:{read:true,review:true},
    catalog:{},localStamp:()=>undefined,scope:p=>p.chat,matches:(a,b)=>a===b}
  const action=compileFunction(handlers+'\nreturn action',Object.keys(deps))(...Object.values(deps))
  const mode=(access,extra)=>action('mode',{id:'review',access,trust:true,scope:chat.id,...extra})
  const context={chatId:chat.id,id:turn.id,provider:prefs.provider,model:turn.model,mode:'review',signal:AbortSignal.timeout(5000),
    computer,web,allowFull:()=>turn.access==='full'&&chat.options.access==='full',announce(){},auto(){},
    confirm:question=>ask({tool:computer?'Computer':'Browser',...question})}
  return {mode,entry,store,linked,chat,turn,pending,ask,context,revoked,
    revoke:()=>action('revokeGrant',{id:chat.id,project})}
}

test('revoking a running work grant also invalidates only that conversation’s live review and media',async()=>{
  const calls=[]
  const {TaskPort}=await import('../src/task-port.mjs')
  const port={allowed:id=>id==='one',clips:{forget:id=>calls.push('video '+id)},retire:TaskPort.prototype.retire,revoked:new Map()}
  const other={allowed:()=>false,retire:TaskPort.prototype.retire,revoked:new Map(),clips:{forget:()=>assert.fail('wrong project')}}
  const companion={session:{ports:new Map([[1,port],[2,other]]),work:{row:{thread:'one'},end:()=>calls.push('ended')}},
    reviews:{forget:id=>calls.push('review '+id)}}
  const {revoke,revoked}=fixture({companion})
  await revoke()
  assert.deepEqual(calls,['ended','review one','video one'])
  assert.deepEqual([...port.revoked.keys()],['one'])
  assert(!other.revoked.size)
  assert.deepEqual(revoked,[{device:undefined,id:'one'}])
})

test('downgrading a running phone turn revokes saved and automatic approval for that conversation',async()=>{
  const {mode,turn,revoked,chat}=fixture()
  Object.assign(turn,{companion:'paired',phoneTrusted:true,phoneAccess:'auto'})
  await mode('ask')
  assert.equal(turn.phoneTrusted,false)
  assert.deepEqual(revoked,[{device:undefined,id:chat.id}])
})

test('granting full access applies only eligible pending operations in this turn',async()=>{
  const {mode,ask,pending,linked}=fixture()
  const patch={before:null,after:'hello'}
  const delegated={tool:'Write',summary:'notes.md',patch,requestedBy:'Writer',round:1}
  const other={tool:'Edit',linked:true,roots:[linked],summary:path.join(linked,'doc.txt'),patch}
  const remain=[
    {tool:'Remember'},{tool:'Schedule'},{tool:'AskUser'},{tool:'CreateSkill'},{tool:'ImportExtension'},
    {tool:'mcp__calendar__send'},{tool:'Search'},{tool:'CreateOffice',patch:{digest:'abc',wordSections:{}}},
    {...delegated,summary:'package.json'},{...other,summary:path.resolve('outside.md')},
    {tool:'Read',linked:true,roots:[linked]},{tool:'Browser'},{tool:'Computer',computerAuto:true}
  ]
  const local=[{tool:'Write',patch},{tool:'CreateOffice',patch:{digest:'abc'}}]
  const extended=[{tool:'Bash',linked:true},delegated,other]
  const answers=[...local,...extended].map(ask)
  remain.forEach(ask)
  await assert.rejects(mode('full',{scope:'other'}))
  await assert.rejects(mode('full',{trust:'yes'}))
  assert.equal(pending.size,remain.length+local.length+extended.length)
  await mode('full')
  assert.deepEqual([...pending.keys()],[...extended,...remain])
  await mode('full',{extended:true})
  assert.deepEqual([...pending.keys()],remain)
  assert((await Promise.all(answers)).every(x=>x===true))
})

test('read-only cancels pending operations but keeps user questions; plan and timer never inherit full access',async()=>{
  for(const kind of ['plan','timer','read']){
    const f=fixture()
    if(kind==='read')f.turn.mode='read'
    else f.turn[kind]=true
    f.ask({tool:'AskUser'})
    const write=f.ask({tool:'Write',patch:{after:'hello'}})
    await f.mode('full')
    assert.equal(f.pending.size,2)
    await f.mode('ask',{id:'read'})
    assert.equal(await write,false)
    assert.deepEqual([...f.pending.keys()],[{tool:'AskUser'}])
  }
})

async function connected(t,auto){
  const {Computer}=await import('../src/desktop.mjs')
  const ops=[]
  const helper={stop(){},async run(cmd){
    if(cmd.op==='list')return [{id:'window',app:'Synthetic',label:'Control fixture'}]
    if(cmd.op==='arm')return true
    ops.push(cmd.op)
    if(cmd.op==='see')return {width:200,height:100,jpeg:'/9j/fake'}
    return {controls:[],foreground:true}
  }}
  const computer=new Computer({register:()=>true,unregister(){}},()=>{},()=>assert.fail('unrelated task cancelled'),()=>helper)
  t.after(()=>computer.stop())
  const f=fixture({computer})
  const scope={chat:f.chat.id,project:f.chat.project,mode:'review',provider:'local',model:'demo',access:'ask'}
  await computer.list()
  await computer.select({id:'window',auto},scope,()=>true)
  computer.attach(computer.verify(computer.state().computerActive.token,scope),f.chat)
  return {...f,ops,computer,run:input=>execute(f.context,{name:'Computer',input})}
}

test('a live upgrade resumes ordinary window actions, but never overrides per-action selection or Ctrl+C/S',async t=>{
  for(const auto of [undefined,false]){
    const f=await connected(t,auto)
    const see=f.run({op:'see'})
    assert.equal(f.pending.size,1)
    await f.mode('full')
    if(auto===false){
      assert.equal(f.pending.size,1)
      f.pending.values().next().value.answer(true)
    }else assert.equal(f.pending.size,0)
    await see
    assert.deepEqual(f.ops,['see'])
  }
  for(const key of ['ctrl+c','ctrl+s']){
    const f=await connected(t,true)
    const see=f.run({op:'see'})
    f.pending.values().next().value.answer(true)
    await see
    const shortcut=f.run({op:'shortcut',key})
    await f.mode('full')
    assert.equal(f.pending.size,1)
    const rejected=assert.rejects(shortcut)
    await f.revoke()
    await rejected
    assert.equal(f.computer.link,null)
    await f.mode('full')
    assert.deepEqual(f.ops,['see'])
  }
})

test('a live grant covers ordinary temporary pages only, and downgrade invalidates outstanding browser tickets',async()=>{
  const hooks=registerHooks({resolve(id,ctx,next){
    if(id==='electron')return {url:'data:text/javascript,export let WebContentsView,session,BrowserWindow,shell',shortCircuit:true}
    return next(id,ctx)
  }})
  let web
  try{web=new (await import('../src/browser.mjs')).WebPanel()}finally{hooks.deregister()}
  web.sync=()=>{}
  let reads=0
  web.wc={getURL:()=>'https://example.org/',isLoadingMainFrame:()=>false,isDestroyed:()=>false,
    executeJavaScriptInIsolatedWorld:async()=>{reads++;return {controls:[{label:'submit',link:'https://other.test/form'}]}}}
  web.tab={wc:web.wc,generation:0,owner:'one'}
  web.tabs.push(web.tab)
  const f=fixture({web})
  const asked=Promise.withResolvers()
  const confirm=f.context.confirm
  f.context.confirm=q=>{asked.resolve();return confirm(q)}
  const run=input=>execute(f.context,{name:'Browser',input})
  const read=run({op:'read'})
  await Promise.race([read,asked.promise])
  assert.equal(f.pending.size,1)
  await f.mode('full')
  assert.equal(f.pending.size,0)
  await read
  assert.equal(reads,1)
  const click=run({op:'click',ref:1})
  await f.mode('full')
  assert.equal(f.pending.size,1)
  const rejected=assert.rejects(click)
  await f.mode('ask')
  await rejected
  assert.equal(web.pendingApprovals.size,0)
  assert.equal(web.tab.snapshot,null)
  assert.equal(reads,1)
})

test('all matching phone leases end before a preview is retired, without ending unrelated work',async()=>{
  const calls=[]
  const make=(device,id)=>({
    ports:new Map([[device,{allowed:thread=>thread===id,retire:()=>calls.push(device+' closed')}]]),
    work:{row:{thread:id},end:()=>calls.push(device+' stopped')}
  })
  const active=make('c','another')
  const companion={session:active,sessions:[make('a','one'),active,make('b','one')],
    reviews:{forget:id=>calls.push('retired '+id)}}
  const {revoke}=fixture({companion})
  await revoke()
  assert.deepEqual(calls,['a stopped','b stopped','retired one','a closed','b closed'])
})
