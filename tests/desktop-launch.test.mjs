import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {createDesktopLauncher,desktopLaunchApps} from '../src/desktop-launch.mjs'

const env={SystemRoot:'C:\\Windows',windir:'C:\\WINDOWS',ProgramFiles:'C:\\Program Files',
  'ProgramFiles(x86)':'C:\\Program Files (x86)',LOCALAPPDATA:'C:\\Users\\sample\\AppData\\Local'}
const normal={isFile:()=>true,isSymbolicLink:()=>false}
const files={async lstat(){return normal},async realpath(p){return p}}
function fixture(overrides={}){
  const launched=[]
  const launch=createDesktopLauncher({platform:'win32',env,files,pause:async()=>{},
    spawn:(exe,args)=>{launched.push({exe,args})},...overrides})
  return {launch,launched}
}
const edge=(id,label='Untitled',windowKey)=>({app:'msedge',label,id,windowKey,monitor:'display',process:1234})
const series=(...lists)=>()=>{assert(lists.length,'unexpected poll');return lists.shift()}

test('four fixed apps use only machine paths and new-window flags; no machine identifiers leave the picker',async()=>{
  const expected={
    edge:['C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe','msedge',['--new-window','about:blank']],
    chrome:['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','Chrome.exe',['--new-window','about:blank']],
    notepad:['C:\\Windows\\System32\\notepad.exe','Notepad',[]],
    calculator:['C:\\Windows\\System32\\calc.exe','CalculatorApp',[]]
  }
  assert.deepEqual(desktopLaunchApps.map(a=>a.id),Object.keys(expected))
  for(const [id,[exe,app,args]] of Object.entries(expected)){
    const {launch,launched}=fixture()
    const result=await launch(id,{listWindows:series([],[{...edge('item','Ready','window-1'),app}])})
    assert.deepEqual(launched,[{exe,args}])
    assert.deepEqual(result,{status:'opened',ids:['item'],rows:[{app,id:'item',label:'Ready',monitor:'display'}]})
    assert(!JSON.stringify(result).includes('window-1'))
  }
})

test('never treats a new picker ID, different application or renamed old window as the new Edge window',async()=>{
  const {launch,launched}=fixture()
  const other={...edge('elsewhere'),app:'chrome'}
  const result=await launch('edge',{listWindows:series(
    [edge('old','Existing','a')],
    [edge('next','Changed','a'),other],
    [edge('latest','Changed','a'),edge('new','Changed','b'),other])})
  assert.equal(launched.length,1)
  assert.deepEqual(result.ids,['new'])
  assert.deepEqual(result.rows.map(r=>r.id),['latest','new','elsewhere'])
})

test('without stable identity, wait for count growth and never guess the identity of a duplicate',async()=>{
  const one=await fixture().launch('edge',{listWindows:series(
    [edge('old')],[edge('renamed','Updated')],[edge('latest'),edge('added','New')])})
  assert.deepEqual(one.ids,['added'])
  for(const [before,after] of [
    [[edge('one')],[edge('two'),edge('three')]],
    [[edge('a','A'),edge('b','B')],[edge('c','A'),edge('d','A'),edge('e','New')]]
  ]){
    const result=await fixture().launch('edge',{listWindows:series(before,after)})
    assert.equal(result.status,'ambiguous')
    assert.deepEqual(result.ids,[])
  }
  const several=await fixture().launch('edge',{listWindows:series([],[edge('x','A'),edge('y','B')])})
  assert.equal(several.status,'ambiguous')
  assert.deepEqual(several.ids,['x','y'])
})

test('Windows 10 calculator host requires its exact app label',async()=>{
  const row={...edge('other'),app:'ApplicationFrameHost'}
  const result=await fixture().launch('calculator',{listWindows:series([],[row],[row,{...row,id:'calc',label:'计算器'}])})
  assert.deepEqual(result.ids,['calc'])
})

test('reject arbitrary commands, extra URL fields, unknown IDs and unsupported platforms before launch',async()=>{
  const {launch,launched}=fixture()
  for(const id of ['cmd','edge https://example.org','../chrome','__proto__','https://example.org',{id:'notepad'},null])
    await assert.rejects(launch(id,{listWindows:()=>[]}),/选择/)
  for(const extra of [{url:'https://example.org'},{args:['--guest']},{path:'other.exe'},{command:'anything'}])
    await assert.rejects(launch('chrome',{listWindows:()=>[],...extra}),/选择/)
  await assert.rejects(fixture({platform:'linux'}).launch('notepad',{listWindows:()=>[]}),/Windows/)
  assert.deepEqual(launched,[])
})

test('fallback to the exact x86 installation; no user-local, redirected, symlink or arbitrary executable',async()=>{
  const probe=[]
  const {launch,launched}=fixture({files:{...files,lstat:async path=>{
    probe.push(path)
    if(!path.includes('(x86)'))throw Error('missing')
    return normal
  }}})
  await launch('edge',{listWindows:series([],[edge('new')])})
  assert.equal(probe.length,2)
  assert.equal(launched[0].exe,'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe')
  for(const override of [
    {files:{...files,realpath:async()=>env.LOCALAPPDATA+'\\msedge.exe'}},
    {files:{...files,lstat:async()=>({...normal,isSymbolicLink:()=>true})}},
    {env:{...env,ProgramFiles:'D:\\user\\Program Files','ProgramFiles(x86)':'\\\\server\\apps'}},
    {env:{...env,SystemRoot:'C:\\untrusted'}}
  ]){
    const invalid=fixture(override)
    await assert.rejects(invalid.launch('edge',{listWindows:()=>assert.fail()}),/可信系统安装/)
    assert.deepEqual(invalid.launched,[])
  }
})

test('explicit cancellation before or during listing cannot launch a late application',async()=>{
  const {launch,launched}=fixture()
  const pre=new AbortController()
  pre.abort()
  await assert.rejects(launch('edge',{signal:pre.signal,listWindows:()=>assert.fail()}),{name:'AbortError'})
  const controller=new AbortController()
  let release
  const pending=launch('edge',{signal:controller.signal,listWindows:signal=>new Promise(resolve=>{
    release=()=>{assert(signal.aborted);resolve([])}
    controller.abort()
  })})
  await assert.rejects(pending,{name:'AbortError'})
  release()
  await sleep(0)
  assert.deepEqual(launched,[])
})

test('timeout discards late enumeration and never launches again',async()=>{
  const {launch,launched}=fixture()
  let calls=0,release
  const result=await launch('edge',{timeoutMs:70,listWindows:()=>++calls===1?[]:new Promise(resolve=>{release=resolve})})
  assert.deepEqual(result,{status:'timeout',ids:[],rows:[]})
  release([edge('late')])
  await sleep(0)
  assert.equal(launched.length,1)
  assert.equal(calls,2)
  const never=fixture()
  assert.equal((await never.launch('edge',{timeoutMs:20,listWindows:()=>new Promise(()=>{})})).status,'timeout')
  assert.deepEqual(never.launched,[])
})

test('an already-running application may reuse its existing window; timeout returns no suggested selection',async()=>{
  const {launch,launched}=fixture({pause:()=>sleep(5)})
  const result=await launch('edge',{timeoutMs:60,listWindows:()=>[edge('same','Existing','old')]})
  assert.equal(result.status,'timeout')
  assert.deepEqual(result.ids,[])
  assert.equal(launched.length,1)
})

test('failure does not expose paths or spawn again, cancellation after launch never authorizes a window',async()=>{
  const failed=fixture({spawn:()=>{throw Error('private path')}})
  await assert.rejects(failed.launch('edge',{listWindows:()=>[]}),{message:'无法启动 Microsoft Edge，请检查应用是否可用。'})
  const listing=fixture()
  await assert.rejects(listing.launch('edge',{listWindows:()=>{throw Error('private path')}}),/窗口列表/)
  assert.deepEqual(listing.launched,[])
  const controller=new AbortController()
  const running=fixture({pause:()=>controller.abort()})
  await assert.rejects(running.launch('edge',{listWindows:()=>[],signal:controller.signal}),{name:'AbortError'})
  assert.equal(running.launched.length,1)
})

test('a disabled external browser is never offered or armed, including during first run',async()=>{
  const {launch}=fixture()
  const held=[edge('waiting:ignore','','3:4')]
  assert.deepEqual(await launch('edge',{listWindows:series([],held,held,held,held,held)}),{status:'blocked',ids:[],rows:[]})
  const ready=await launch('edge',{listWindows:series([],held,[edge('new','Blank','3:4')])})
  assert.deepEqual(ready.ids,['new'])
})
