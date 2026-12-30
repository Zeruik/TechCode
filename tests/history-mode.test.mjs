import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {launchDesktop} from '../src/history-mode.mjs'
import {startHistory} from '../src/history-window.mjs'
import {openHistory} from '../src/history-reader.mjs'
import {receiptSummary,receiptArtifactRows} from '../src/receipt-presentation.mjs'
import {workMap} from '../src/work-map.mjs'
import {createRun,advanceRun} from '../src/run-state.mjs'

test('normal startup is default, explicit offline never initializes normal services even on failure',()=>{
  const calls=[]
  const normal=()=>calls.push('normal')
  const review=()=>calls.push('review')
  for(const argv of [[],['--pet'],['--ide'],['--offline-history-disabled']])launchDesktop(argv,normal,review)
  launchDesktop(['--pet','--offline-history'],normal,review)
  assert.throws(()=>launchDesktop(['--offline-history'],normal,()=>{throw Error('failed')}))
  assert.deepEqual(calls,['normal','normal','normal','normal','review'])
})

function sample(t){
  const base=path.resolve('qa')
  fs.mkdirSync(base,{recursive:true})
  const dir=fs.mkdtempSync(path.join(base,'history-src-'))
  const data=path.join(dir,'TechCode','Data'),id=randomUUID()
  const parent=path.join(data,'chats',id),file=path.join(parent,'chat.json')
  fs.mkdirSync(parent,{recursive:true})
  fs.writeFileSync(path.join(data,'.techcode-data'),'TechCode\n')
  const turn={id:randomUUID(),at:1,status:'running',prompt:'example',model:'saved-name',
    items:[{kind:'tool',tool:'Write',id:'one',summary:'example.txt',done:true,input:'excluded'},
      {kind:'tool',id:'two',tool:'mcp__example',unconfirmed:true,done:true},{kind:'text',content:'partial'}],
    artifacts:[{file:'example.txt',verified:true,sha256:'a'.repeat(64),callId:'one'}]}
  createRun(turn)
  assert(advanceRun(turn,'start','request',2))
  fs.writeFileSync(file,JSON.stringify({id,project:'synthetic',title:'fixture',turns:[turn],options:{access:'excluded'}}))
  t.after(()=>{
    fs.unlinkSync(file);fs.unlinkSync(path.join(data,'.techcode-data'))
    for(const folder of [parent,path.dirname(parent),data,path.dirname(data),dir])fs.rmdirSync(folder)
  })
  return {dir,data,id,file,turn}
}

test('read-only review preserves recovery tape, partial reply, positive and unknown evidence without replay',t=>{
  const {data,id,file,turn}=sample(t)
  const bytes=fs.readFileSync(file)
  for(let i=0;i<2;i++){
    const read=openHistory(data)
    assert.equal(read('historyList').rows[0].id,id)
    const [row]=read('historyRead',{id})
    assert.equal(row.status,'running')
    assert.deepEqual(row.execution,turn.execution)
    assert.equal(row.items.at(-1).content,'partial')
    assert.equal(row.model,turn.model)
    assert.doesNotMatch(JSON.stringify(row),/excluded/)
    assert.deepEqual(workMap(row,{manual:true}),workMap(turn,{manual:true}))
    assert.deepEqual(receiptSummary(row),receiptSummary(turn))
    assert.equal(receiptSummary(row).unknown,1)
    assert.equal(receiptArtifactRows(row)[0].state,'verified')
    assert.deepEqual(fs.readFileSync(file),bytes)
  }
})

test('invalid record remains intact and never becomes an empty successful run',t=>{
  const {file,data,id}=sample(t)
  const read=openHistory(data)
  fs.writeFileSync(file,'{')
  assert.deepEqual(read('historyList'),{language:'zh-CN',rows:[],skipped:1})
  assert.throws(()=>read('historyRead',{id}))
  assert.equal(fs.readFileSync(file,'utf8'),'{')
})

test('isolated window stub accepts only local reads, no catalog, timer, model route or approval',async t=>{
  const {dir,id,data}=sample(t)
  const noop=()=>{}
  let handle,filter,wc,shown=false
  const app={setName:noop,commandLine:{appendSwitch:noop},on:noop,whenReady:async()=>{},requestSingleInstanceLock:()=>true,
    getPath:()=>dir,getAppPath:()=>path.join(dir,'TechCode','x','y','z'),setPath:(k,v)=>assert.equal(v,data),quit:()=>assert.fail()}
  class BrowserWindow{
    constructor(opts){
      assert.equal(opts.webPreferences.partition,'offline-history')
      wc=this.webContents={mainFrame:{},session:{webRequest:{onBeforeRequest:f=>{filter=f}},setPermissionRequestHandler:noop},
        setWindowOpenHandler:noop,on:noop}
    }
    loadURL(url){assert.ok(url.endsWith('#offline-history'));wc.getURL=()=>url}
    show(){shown=true}
  }
  await launchDesktop(['--offline-history'],()=>assert.fail(),()=>startHistory({app,BrowserWindow,
    Menu:{setApplicationMenu:noop},ipcMain:{handle:(key,fn)=>{assert.equal(key,'local-app');handle=fn}},
    dialog:{showErrorBox:()=>assert.fail()}}))
  assert.ok(shown)
  const event={sender:wc,senderFrame:wc.mainFrame}
  for(const op of ['init','refresh','check','auto','timer','send','select','resume','approve','historyWrite'])
    assert.ok(handle(event,op,{id}).error)
  assert.ok(handle({...event,senderFrame:{}},'historyList').error)
  assert.equal(handle(event,'historyRead',{id}).value[0].model,'saved-name')
  for(const url of ['http://127.0.0.1/','https://model.invalid/','ws://localhost/'])
    filter({url},r=>assert.equal(r.cancel,true))
})

test('actual desktop entry loads only the selected runtime',async()=>{
  const {registerHooks}=await import('node:module')
  const normal=new URL('../src/main.mjs',import.meta.url).href
  const review=new URL('../src/history-window.mjs',import.meta.url).href
  const calls=[]
  const hooks=registerHooks({
    resolve(specifier,ctx,next){
      if(specifier==='electron')return {shortCircuit:true,url:'data:text/javascript,export const stub=true'}
      const resolved=next(specifier,ctx)
      if([normal,review].includes(resolved.url))return {...resolved,url:resolved.url+'?stub'}
      return resolved
    },
    load(url,ctx,next){
      if(url===normal+'?stub'||url===review+'?stub'){
        calls.push(url===normal+'?stub'?'normal':'review')
        return {shortCircuit:true,format:'module',source:'export function startHistory(e){if(!e.stub)throw Error()}'}
      }
      return next(url,ctx)
    }
  })
  const old=process.argv
  try{
    process.argv=['TechCode','--offline-history','--pet']
    await import('../src/desktop-entry.mjs?offline')
    assert.deepEqual(calls,['review'])
    process.argv=['TechCode']
    await import('../src/desktop-entry.mjs?normal')
    assert.deepEqual(calls,['review','normal'])
  }finally{process.argv=old;hooks.deregister()}
})
