import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {EventEmitter} from 'node:events'
import {execute} from '../src/actions.mjs'
import {Scheduler} from '../src/jobs.mjs'
import {Store} from '../src/store.mjs'
import {Timers,future} from '../src/timers.mjs'
import {editorFile,extensionId} from '../src/editor.mjs'
import {checkedUrl} from '../src/web-actions.mjs'
import {installData} from '../src/profile.mjs'
import {asr,speak,AudioService} from '../src/voice.mjs'
import {wave} from '../src/audio.mjs'
import {protectData,inside} from '../src/paths.mjs'

const temp=()=>{fs.mkdirSync('qa',{recursive:true});return fs.mkdtempSync(path.resolve('qa/unit-'))}
const delay=n=>new Promise(r=>setTimeout(r,n))
test('manual editing rejects concurrent writes, credentials and project changes',()=>{
  const project=temp(),name='code.py'
  const open=create=>editorFile(project,'editOpen',{project,name,create})
  const save=(hash,content)=>editorFile(project,'editSave',{project,name,hash,content})
  assert.equal(open(true).hash,null)
  const {hash}=save(null,'示例\r\n')
  assert.equal(open().hash,hash)
  fs.writeFileSync(path.join(project,name),'change')
  assert.throws(()=>save(hash,'draft'),/修改/)
  assert.throws(()=>save(open().hash,'sk-'+'x'.repeat(32)),/密钥/)
  assert.throws(()=>editorFile(project,'editOpen',{project:'another',name}))
  assert.equal(open().content,'change')
  assert(!extensionId('publisher.exe/../exit'))
})
test('browser allows only encrypted or loopback web URLs',()=>{
  for(const url of ['file:///c:/','http://example.org/','https://name:pass@example.org/','javascript:void(0)','vscode:extension/a.b','http://localhost.attacker.invalid/'])assert.throws(()=>checkedUrl(url))
  assert.equal(checkedUrl('http://127.0.0.1:3000'),'http://127.0.0.1:3000/')
})
test('installation creates a private, complete profile once and prevents parent project access',()=>{
  const root=temp(),old=path.join(root,'TechCode')
  fs.mkdirSync(path.join(old,'chats','test'),{recursive:true})
  for(const name of ['vault.json','Local State','chats/test/record'])fs.writeFileSync(path.join(old,name),'demo '+name)
  const dir=installData(root,root)
  assert(fs.existsSync(path.join(dir,'.techcode-data')))
  for(const name of ['vault.json','Local State','chats/test/record'])assert.equal(fs.readFileSync(path.join(dir,name),'utf8'),'demo '+name)
  fs.writeFileSync(path.join(old,'Local State'),'changed')
  installData(root,root)
  assert.equal(fs.readFileSync(path.join(dir,'Local State'),'utf8'),'demo Local State')
  protectData(dir)
  assert.throws(()=>inside(root,'Data/Local State'),/私有/)
})
test('write authorizations are revocable and never imply consent to an executable or a skill',async()=>{
  const project=temp(),signal=new AbortController().signal
  let grant=true,automatic=0,questions=0
  const c={mode:'review',project,skillRoot:project,signal,allowWrite:()=>grant,announce(){},
    auto:()=>automatic++,confirm:async()=>{questions++;return false}}
  const write=name=>execute(c,{name:'Write',input:{file_path:name,content:'sample'}})
  await write('a.txt')
  await assert.rejects(write('init.ps1'))
  await assert.rejects(execute(c,{name:'CreateSkill',input:{name:'demo',description:'abc',instructions:'abc'}}))
  grant=false
  await assert.rejects(write('b.txt'))
  assert.equal(automatic,1);assert.equal(questions,3)
  assert(!fs.existsSync(path.join(project,'init.ps1')))
})
test('question deadline accepts only a proposal, never tool permissions',async()=>{
  const project=temp(),store=new Store(path.join(project,'test'),project)
  const chat=store.begin('测试',[]),out=[]
  const jobs=new Scheduler(store,()=>{},null,async({ask,controller})=>{
    for(const tool of ['AskUser','Bash'])out.push(await ask({tool,callId:tool,until:Date.now()+12,options:['safe','other']},controller.signal))
    return {session:'test'}
  })
  jobs.enqueue(chat,'',{})
  try{
    for(let i=0;!out.length&&i<80;i++)await delay(5)
    await delay(40)
    assert.deepEqual(out,[{choice:0,auto:true}])
    assert.throws(()=>jobs.permission(chat.id,chat.turns[0].id,'Bash',true,0))
  }finally{await jobs.stopAll()}
  assert.equal(out[1],false)
})
test('timers persist claims, skip overlap and downtime, retain history on restart',async()=>{
  const dir=temp(),now=new Date(2026,2,6,12).getTime()
  let calls=0
  const make=()=>new Timers(dir,async()=>String(++calls),()=>{})
  const t=make(),time=now+1000
  t.create({title:'check',prompt:'test',rule:'hour',time},{},now)
  await Promise.all([t.tick(time),t.tick(time)])
  assert.equal(calls,1)
  await t.tick(time+3600000)
  assert.equal(calls,1)
  t.done('1','done')
  const next=make()
  assert.equal(next.rows[0].history[0].status,'done')
  await next.tick(time+7200000,true)
  assert.equal(calls,1)
  await next.tick(time+10800000)
  assert.equal(calls,2)
  assert.equal(new Date(future('work',now,now)).getDay(),1)
})
test('voice selects separate provider, validates a manual session, uses WAV and does not resend after cancellation',async()=>{
  const key='sk-'+'f'.repeat(32),cfg={asr:'deepseek',tts:'deepseek'},a={provider:'deepseek',data:wave(new Uint8Array(16000),16000)}
  let called=0
  const svc=new AudioService({key:()=>key,status:()=>({deepseek:true})},async(url,opts)=>{
    called++;assert.equal(opts.headers.Authorization,'Bearer '+key)
    assert.equal(url,'https://api.deepseek.com/v1/tools/asr')
    assert.equal(opts.body.get('file').name,'speech.wav');return Response.json({text:'测试'})
  })
  await assert.rejects(svc.handle(1,'asr',a,cfg))
  await svc.handle(1,'start',a,cfg)
  assert(svc.microphone(1));assert(!svc.microphone(2))
  svc.cancel(1)
  await assert.rejects(svc.handle(1,'asr',a,cfg))
  await svc.handle(1,'start',a,cfg)
  assert.equal(await svc.handle(1,'asr',a,cfg),'测试');assert.equal(called,1)
  await asr('openai','sk-'+'G'.repeat(36),a.data,async(url,opts)=>{
    assert.equal(url,'https://api.openai.com/v1/audio/transcriptions')
    assert.equal(opts.body.get('model'),'gpt-transcribe')
    return Response.json({text:'测试'})
  })
})
test('OpenAI realtime speech sends only the selected text and returns 24 kHz audio',async()=>{
  class Mock extends EventEmitter{
    constructor(url,opts){
      super();assert(url.startsWith('wss://api.openai.com/'));assert.equal(opts.followRedirects,false)
      queueMicrotask(()=>this.emit('message',JSON.stringify({type:'session.created'})))
    }
    send(body){
      const {response}=JSON.parse(body)
      assert.equal(response.conversation,'none')
      assert.equal(response.input[0].content[0].text,'hello')
      assert.deepEqual(response.tools,[])
      this.emit('message',JSON.stringify({type:'response.output_audio.delta',delta:'AQACAA=='}))
      this.emit('message',JSON.stringify({type:'response.done',response:{status:'completed'}}))
    }
    close(){}
  }
  const result=await speak('openai','cedar','sk-'+'G'.repeat(36),'hello',null,AbortSignal.timeout(5000),null,Mock)
  assert.equal(result.length,48)
  assert.equal(Buffer.from(result).readUInt32LE(24),24000)
})
