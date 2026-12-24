import assert from 'node:assert/strict'
import test from 'node:test'
import {runInNewContext} from 'node:vm'
import {composerBlocks,installBlocked,installMessage,installReasons,inspectInstall,rendererClear,rendererReasons} from '../src/install-gate.mjs'
import {petRequest,petDecision} from '../src/pet-request.mjs'
test('idle install requires five minutes and all opt-ins, no dirty surfaces or live jobs',async()=>{
  const base={seconds:300,enabled:true,download:true,idle:true}
  assert(!installBlocked(base,true))
  for(const key of ['jobs','dirty','terminals','computer','scheduling','review','audio','naming','evolving','deferred','soon','tabs','lock','control'])
    assert(installBlocked({...base,[key]:1},true),key)
  for(const key of ['enabled','download','idle'])assert(installBlocked({...base,[key]:false},true))
  assert(installBlocked({...base,seconds:299},true))
  const w=ok=>({isDestroyed:()=>false,webContents:{isDestroyed:()=>false,executeJavaScript:async()=>ok}})
  assert(await rendererClear(w(true),null,true));assert(!await rendererClear(w(true),w(false),true));assert(!await rendererClear(null,null,true))
})
const windowFor=(dataset={updateClear:'1'},sync='',dialog=false,draftRevision)=>({
  isDestroyed:()=>false,webContents:{isDestroyed:()=>false,executeJavaScript:async script=>{
    const result=runInNewContext(script,{document:{
      documentElement:{dataset},querySelector:selector=>selector==='[data-draft-sync]'?
        sync?{dataset:{draftSync:sync,draftRevision}}:null:dialog?{}:null
    }})
    return structuredClone(result)
  }}
})
test('phone pairing alone is not a blocker, while an in-memory draft, pending synchronization or conflicting editors are',async()=>{
  const paired={companion:{state:'connected'},mobileDrafts:[{title:'hidden-title'}]}
  assert.deepEqual(installReasons(paired),[])
  assert.deepEqual(await inspectInstall(()=>paired,windowFor()),[])
  assert.deepEqual(await inspectInstall(()=>({...paired,volatileDraft:true}),windowFor()),['volatileDraft'])
  for(const state of ['pending','error','conflict']){
    const w=windowFor({updateClear:'1'},state)
    assert.deepEqual(await rendererReasons(w),[state])
    assert(!(await rendererClear(w,null,true)))
  }
  assert(await rendererClear(windowFor({updateClear:'1'},'saved')))
  // A successful mirror is not permission to throw away a nonempty input.
  assert.deepEqual(await rendererReasons(windowFor({updateClear:'0',updateReasons:'draft'},'saved')),['draft'])
})
test('manual install identifies hidden drafts, references, uploads and live host work without exposing their contents',async()=>{
  assert.deepEqual(composerBlocks({ready:true}),[])
  assert.deepEqual(composerBlocks({ready:false}),['main'])
  for(const key of ['other','dirty','draft','files','chosen','attachment','loading','sending']){
    const reasons=composerBlocks({ready:true,[key]:'hidden-text'})
    assert.deepEqual(reasons,[key])
    assert(!(await rendererClear(windowFor({updateClear:'0',updateReasons:reasons.join(',')}))))
  }
  const state={dirty:1,jobs:2,terminals:1,account:{id:'hidden-account'},repairs:true}
  const reasons=await inspectInstall(()=>state,windowFor({updateClear:'0',updateReasons:'dirty,other,files'}),windowFor({updateClear:'0'}))
  assert.deepEqual(reasons,['dirty','jobs','terminals','repairs','account','other','files','quick'])
  const message=installMessage(reasons)
  for(const word of ['编辑器','任务','终端','快速修复','账号','其他对话','文件引用','桌宠'])assert(message.includes(word))
  assert.doesNotMatch(message,/hidden|录音|手机配对/)
  assert.match(installMessage(['jobs'],true),/已安装.*暂未重启/)
})
test('a late job or editor failure still stops installation and a manual confirm dialog does not block itself',async()=>{
  const state={},main=windowFor(),clear=main.webContents.executeJavaScript
  main.webContents.executeJavaScript=async script=>{state.jobs=1;return clear(script)}
  assert.deepEqual(await inspectInstall(()=>state,main),['jobs'])
  const dialog=windowFor({updateClear:'1'},'',true)
  assert(await rendererClear(dialog,null,false))
  assert(!(await rendererClear(dialog,null,true)))
  assert.deepEqual(await rendererReasons(windowFor({})),['main'])
  assert.deepEqual(await rendererReasons(windowFor({updateClear:'0',updateReasons:'hidden-text'})),['main'])
  main.webContents.executeJavaScript=async()=>{throw Error('hidden-error')}
  assert.deepEqual(await rendererReasons(main),['main'])
  assert.deepEqual(await rendererReasons(windowFor(),main),['quick'])
})
test('pet allows only a visible, exact request and cannot persist or elevate permissions',()=>{
  const calls=[],jobs={permission:(...args)=>calls.push(args)},where={chat:'a',last:'b'}
  const q=petRequest({tool:'Write',callId:'one',summary:'notes.txt',patch:{before:null,after:'test'}})
  petDecision(jobs,q,where,{call:'one',kind:'yes'});assert.deepEqual(calls,[['a','b','one',true]])
  assert.throws(()=>petDecision(jobs,q,where,{call:'other',kind:'yes'}));assert.throws(()=>petDecision(jobs,q,where,{call:'one',kind:'yes',grant:'full'}))
  assert(!petRequest({tool:'Write',summary:'file',patch:{after:'x'.repeat(4501)}}))
  assert(!petRequest({tool:'Bash',summary:'build'}));assert(!petRequest({tool:'Write',summary:'folder',linked:true,patch:{after:'test'}}))
  assert(!petRequest({tool:'Browser',summary:'form',webOrigin:'example.org'}))
  const plan=petRequest({tool:'AskUser',summary:'pick',callId:'plan',options:['a','b']})
  petDecision(jobs,plan,where,{call:'plan',kind:'choose',choice:1});assert.deepEqual(calls.at(-1),['a','b','plan',null,1])
})

test('only the exact saved active draft can release a deliberate install, never idle or a different blocker',async()=>{
  const rev='bc'.repeat(32),verify=v=>v===rev
  const w=(issue='draft',sync='saved',id=rev)=>windowFor({updateClear:'0',updateReasons:issue},sync,false,id)
  const check=(main,v=verify,idle=false,quick)=>inspectInstall(()=>({}),main,quick,idle,v)
  assert.deepEqual(await check(w()),[])
  assert.deepEqual(await check(w(),()=>Promise.resolve(true)),['draft'])
  assert.deepEqual(await check(w(),()=>false),['draft'])
  assert.deepEqual(await check(w('draft','saved','bad')),['draft'])
  assert.deepEqual(await check(w('draft','saved','ab'.repeat(32))),['draft'])
  assert.deepEqual(await rendererReasons(w(),null,true,verify),['draft'])
  assert.deepEqual(await check(w('draft,files')),['draft','files'])
  assert.deepEqual(await check(w('draft,other')),['draft','other'])
  assert.deepEqual(await check(w('draft','pending')),['draft','pending'])
  assert.deepEqual(await check(w('draft','conflict')),['draft','conflict'])
  assert.deepEqual(await check(w(),verify,false,w()),['quick'])
  assert.deepEqual(await inspectInstall(()=>({audio:true}),w(),null,false,verify),['audio'])
  assert.deepEqual(await rendererReasons(w()),['draft'])
})
