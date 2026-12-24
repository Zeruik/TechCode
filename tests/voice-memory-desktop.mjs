// Voice summary to a project chat, then reopen in another chat.
// No recording, model account, personal project or external endpoint.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {highlightsVersion} from '../src/release-info.mjs'

fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync.native(fs.mkdtempSync(path.resolve('qa/voice-memory-')))
console.log(path.basename(base))
const dir=path.join(base,'TechCode'),project=path.join(base,'Project')
fs.mkdirSync(project)
const hidden='灰鹤雪原',publicWord='桦林白露',discarded='琉璃风车'
const model='sample/notes',sent=[],errors=[]
const server=http.createServer(async(req,res)=>{
  assert.ok(!req.headers.authorization&&!req.headers.cookie)
  const send=body=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(body))}
  if(req.url==='/v1/models')return send({data:[{id:model,max_model_len:16384}]})
  if(req.url!=='/v1/chat/completions'){res.writeHead(404);res.end();return}
  let raw=''
  for await(const part of req)raw+=part
  sent.push(JSON.stringify(JSON.parse(raw).messages))
  send({choices:[{message:{role:'assistant',content:'已收到本轮说明。'},finish_reason:'stop'}],
    usage:{prompt_tokens:400,completion_tokens:9}})
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
let app,w
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|windir|path|comspec|TEMP|TMP|ProgramData|ProgramFiles|PATHEXT|SystemDrive)$/i.test(k)))
Object.assign(env,{HOME:base,USERPROFILE:base,APPDATA:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'})
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const click=name=>btn(w,name).click()
const call=async(op,a)=>{
  const result=await w.evaluate(([op,a])=>window.desktop.call(op,a),[op,a])
  if(result.error)throw Error(result.error)
  return result.value
}
const launch=async()=>{
  const executablePath=process.argv[2]
  app=await _electron.launch({executablePath,args:[...(executablePath?[]:[path.resolve('build/app')]),'--start-hidden','--mute-audio'],env})
  w=await app.firstWindow()
  w.on('pageerror',e=>errors.push(e.message))
  w.setDefaultTimeout(12000)
  await (await app.browserWindow(w)).evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(1190,820)})
  await w.emulateMedia({reducedMotion:'reduce'})
  await w.locator('.composer textarea').waitFor()
  const state=await call('init')
  assert.equal(state.dir,dir)
  if(!state.local.includes(model)){
    const checked=await call('check',{id:'local'})
    assert.ok(checked.local.includes(model),'fixture model not in catalog')
    await w.reload()
    await w.locator('.composer textarea').waitFor()
  }
  await w.evaluate(()=>{
    window.attempts=0
    navigator.mediaDevices.getUserMedia=async()=>{window.attempts++;throw Error('No microphone in this test')}
  })
}
const close=async()=>{
  assert.equal(await w.evaluate(()=>window.attempts),0)
  await app.close()
  app=w=null
}
async function speakNote(marker,keepPrivate){
  const text='项目配色采用'+marker+'方案。'
  const room=w.locator('.voiceRoom')
  const note=async line=>{
    await room.locator('.roomInput textarea').fill(line)
    await btn(room,'记为要点').click()
  }
  await click('通话')
  await note(text)
  await note(discarded)
  await room.locator('.roomFeed article').nth(1).locator('input').uncheck()
  await btn(room,'挂断').click()
  assert.equal(await room.locator('.roomEnd textarea').inputValue(),text)
  await btn(room,'存入本对话草稿').click()
  await room.waitFor({state:'detached'})
  const tag=w.locator('.fileTag').filter({hasText:'本轮不计入记忆'})
  await tag.waitFor()
  if(!keepPrivate)await tag.click()
  assert.equal(await tag.count(),Number(keepPrivate))
  assert.equal((await w.locator('.composer textarea').inputValue()).trim(),text)
  await click('发送')
  const end=Date.now()+15000
  let state,t
  do{
    state=await call('init')
    t=state.current.turns.at(-1)
    if(t?.prompt===text&&['done','error','stopped'].includes(t.status)&&!state.pool.length)break
    await w.waitForTimeout(75)
  }while(Date.now()<end)
  if(t.prompt!==text||t.status!=='done')console.log('send failed',state.provider,state.local,state.chat,state.pool,t.status,sent.length,
    (await w.locator('body').innerText()).slice(-320),errors)
  assert.equal(t.status,'done')
  assert.equal(t.prompt,text)
  assert.equal(!!t.omitMemory,keepPrivate)
  assert.ok(sent.at(-1).includes(marker))
  assert.ok(!sent.at(-1).includes(discarded))
}
try{
  const store=new Store(dir,project)
  store.change({autoModels:false,autoTitles:false,autoNotes:true,language:'zh-CN',seenHighlights:highlightsVersion,access:'ask'})
  store.select('local',model,{kind:'compatible',url:'http://127.0.0.1:'+server.address().port+'/v1',model,context:16384})
  const [other,own]=['另一个窗口样本','要点样本'].map(title=>{
    store.project(project)
    const c=store.begin(title,[])
    c.title=title
    c.titleSource='manual'
    Object.assign(c.turns[0],{status:'done',items:[{kind:'text',id:'done',content:title}]})
    store.save(c)
    return c
  })
  store.open(own.id)
  store.ledger?.close()
  await launch()
  await speakNote(hidden,true)
  await speakNote(publicWord,false)
  assert.equal(sent.length,2)
  assert.ok(!sent[1].includes(hidden))
  await close()
  await launch()
  const local=await call('init')
  assert.equal(local.chat,own.id)
  assert.ok(local.current.turns.at(-2).prompt.includes(hidden))
  assert.equal(local.current.turns.at(-2).omitMemory,true)
  for(const scope of ['chat','project']){
    const {rows}=await call('noteSources',{scope,project,chat:own.id})
    assert.ok(rows.some(row=>row.text.includes(publicWord)),scope)
    assert.ok(!rows.some(row=>row.text.includes(hidden)||row.text.includes(discarded)),scope)
  }
  await w.locator('.convo .mainLink').filter({hasText:other.title}).first().click()
  await w.waitForFunction(title=>document.querySelector('.topbar b.truncate')?.textContent===title,other.title)
  assert.equal((await call('init')).chat,other.id)
  await click('记忆与上下文')
  const panel=w.locator('.tcLookup')
  await panel.locator('summary').click()
  const field=panel.getByRole('searchbox')
  for(const word of [hidden,publicWord,discarded]){
    await field.fill(word)
    await btn(panel,'查找来源').click()
    if(word===publicWord){
      await panel.locator('article').filter({hasText:word}).waitFor()
      await btn(panel,'重新核对来源').click()
      await panel.getByText('已核对版本',{exact:true}).waitFor()
    }else{
      await panel.getByText('未找到匹配的来源',{exact:true}).waitFor()
      assert.equal(await panel.locator('article').count(),0)
    }
    const image=await (await app.browserWindow(w)).evaluate(async win=>{
      const frame=await win.webContents.capturePage(undefined,{stayHidden:true})
      if(frame.isEmpty())throw Error('No frame')
      return frame.toPNG().toString('base64')
    })
    fs.writeFileSync(path.join(base,(word===hidden?'hidden':word===publicWord?'shared':'discarded')+'.png'),Buffer.from(image,'base64'))
  }
  assert.equal(sent.length,2)
  await close()
  assert.deepEqual(errors,[])
  console.log('PASS: 2 sends, 2 starts, history kept, default omission, explicit inclusion and omitted line verified across chats')
}catch(e){
  if(w)await w.screenshot({path:path.join(base,'failed.png')}).catch(e=>console.log(e.message.slice(0,104)))
  throw e
}finally{
  if(app)await app.close().catch(()=>{})
  server.close()
}
