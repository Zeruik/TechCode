import assert from 'node:assert/strict'
import test from 'node:test'
import {installBlocked,rendererClear} from '../src/install-gate.mjs'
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
