// Local UI only. No voice capture, audio hardware, account, network or model.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {highlightsVersion} from '../src/release-info.mjs'

fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync.native(fs.mkdtempSync(path.resolve('qa/voice-notes-')))
console.log(path.basename(base))
const project=path.join(base,'Project'),data=path.join(base,'TechCode')
fs.mkdirSync(project)
const store=new Store(data,project)
store.change({autoModels:false,autoTitles:false,language:'zh-CN',seenHighlights:highlightsVersion,access:'ask'})
const threads=process.argv.includes('--threads')
if(threads)store.select('local','qwen3.5:4b',{kind:'ollama',model:'qwen3.5:4b',context:4096,url:'http://127.0.0.1:11434'})
const [second,own]=threads?['另一个样本','口述样本'].map(title=>{
  store.project(project)
  const chat=store.begin(title,[])
  chat.title=title
  chat.titleSource='manual'
  Object.assign(chat.turns[0],{status:'done',items:[{kind:'text',id:'done',content:title}]})
  store.save(chat)
  return chat
}):[]
if(threads)store.open(own.id)
store.ledger?.close()
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|windir|path|comspec|TEMP|TMP|ProgramData|ProgramFiles|PATHEXT|SystemDrive)$/i.test(k)))
Object.assign(env,{HOME:base,USERPROFILE:base,APPDATA:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'})
const app=await _electron.launch({args:[path.resolve('build/app'),'--start-hidden','--mute-audio'],env})
const w=await app.firstWindow()
const errors=[]
w.on('pageerror',e=>errors.push(e.message))
try{
  w.setDefaultTimeout(8000)
  const win=await app.browserWindow(w)
  await win.evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(996,760)})
  await w.emulateMedia({reducedMotion:'reduce'})
  const draft=w.locator('.composer textarea')
  await draft.waitFor()
  const init=async()=>(await w.evaluate(()=>window.desktop.call('init'))).value
  const first=await init()
  assert.equal(first.dir,data)
  await w.evaluate(()=>{
    window.unexpectedCapture=0
    navigator.mediaDevices.getUserMedia=async()=>{window.unexpectedCapture++;throw Error('No capture in this test')}
  })
  const room=w.locator('.voiceRoom')
  const button=(s,name)=>s.getByRole('button',{name,exact:true})
  const open=()=>button(w,'通话').click()
  const click=name=>button(room,name).click()
  const read=room.locator('.roomEnd textarea')
  const snapshot=async name=>{
    await w.waitForTimeout(110)
    const bytes=await win.evaluate(async x=>(await x.webContents.capturePage()).toPNG().toString('base64'))
    fs.writeFileSync(path.join(base,name+'.png'),Buffer.from(bytes,'base64'))
    const overflow=await room.evaluate(el=>[el,...el.querySelectorAll('.roomEnd,.roomCategories,.roomBar,.roomRecap button')].filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.className))
    assert.deepEqual(overflow,[])
  }
  const note=async text=>{
    await room.locator('.roomInput textarea').fill(text)
    await click('记为要点')
  }
  const select=async target=>{
    await w.locator('.convo .mainLink').filter({hasText:target.title}).first().click()
    // The host may have accepted the click before the next React commit.
    // Check the first frame with the new title, not a timeout or a poll of the draft.
    await w.waitForFunction(title=>document.querySelector('.topbar b.truncate')?.textContent===title,target.title)
    const ready=await init()
    assert.equal(ready.chat,target.id)
    assert.equal(ready.current.turns.length,1)
  }
  const omit=w.locator('.fileTag').filter({hasText:'本轮不计入记忆'})
  const otherDraft='另一条对话的原草稿'
  if(threads){
    assert.equal(first.chat,own.id)
    await w.evaluate(()=>{
      const frames=window.chatFrames=[]
      const read=()=>{
        const t=document.querySelector('.topbar b.truncate')?.textContent
        const value=document.querySelector('.composer textarea')?.value
        if(t&&value!==undefined&&frames.at(-1)?.[0]!==t)frames.push([t,value])
      }
      const observer=new MutationObserver(read)
      observer.observe(document.querySelector('.topbar'),{subtree:true,characterData:true,childList:true})
      read()
    })
    await select(second)
    await draft.fill(otherDraft)
    await select(own)
    assert.equal(await draft.inputValue(),'')
  }
  const before='尚未发送的原草稿'
  await draft.fill(before)
  await open()
  const notes=['待办，周五复核','决定：保留原件','需要几份副本？','第二处说明','现场红色样本','待办，排版','不纳入的片段']
  for(const text of notes)await note(text)
  const rows=room.locator('.roomFeed article')
  assert.equal(await rows.count(),notes.length)
  for(const i of [3,4,6])await rows.nth(i).locator('input').uncheck()
  await click('挂断')
  const selected=[notes[0],notes[1],notes[2],notes[5]].join('\n')
  assert.equal(await read.inputValue(),selected)
  const recap=room.locator('.roomRecap')
  await recap.locator('summary').click()
  const search=recap.getByRole('searchbox')
  await search.fill('没有这个词')
  await recap.getByText('没有匹配的原话').waitFor()
  await search.fill('红色')
  assert.equal(await recap.getByRole('button').count(),1)
  await snapshot('find')
  await recap.getByRole('button').click()
  const added=selected+'\n'+notes[4]
  assert.equal(await read.inputValue(),added)
  await recap.locator('summary').click()
  await click('按要点分组')
  const fields=room.locator('.roomCategories select')
  assert.deepEqual(await fields.evaluateAll(nodes=>nodes.map(s=>s.value)),['todo','decision','question','todo','other'])
  await fields.nth(4).selectOption('decision')
  await w.keyboard.press('Escape')
  assert.equal(await read.inputValue(),added)
  await click('按要点分组')
  assert.equal(await fields.nth(4).inputValue(),'other')
  await fields.nth(4).selectOption('question')
  await snapshot('plan')
  await win.evaluate(x=>x.webContents.setZoomFactor(1.5))
  await snapshot('large')
  await click('应用分组')
  const grouped='决定\n'+notes[1]+'\n\n待办\n'+notes[0]+'\n'+notes[5]+'\n\n待核对\n'+notes[2]+'\n'+notes[4]
  assert.equal(await read.inputValue(),grouped)
  await click('撤销分组')
  assert.equal(await read.inputValue(),added)
  await win.evaluate(x=>x.webContents.setZoomFactor(1))
  await click('按要点分组')
  await fields.nth(4).selectOption('question')
  await click('应用分组')
  await snapshot('grouped')
  await read.fill(grouped+'\n人工补充')
  assert.equal(await button(room,'撤销分组').count(),0)
  await click('存入本对话草稿')
  await room.waitFor({state:'detached'})
  const final=await draft.inputValue()
  assert.ok(final.startsWith(before)&&final.endsWith(grouped+'\n人工补充'))
  assert.ok(!final.includes(notes[3])&&!final.includes(notes[6]))
  assert.equal(final.split(notes[4]).length,2)
  await open()
  await note('决定，原文不动')
  await note('只是补一句')
  await rows.nth(1).locator('input').uncheck()
  await click('挂断')
  await click('按要点分组')
  await click('应用分组')
  await recap.locator('summary').click()
  await recap.getByRole('button').click()
  assert.equal(await read.inputValue(),'决定\n决定，原文不动\n\n原话\n只是补一句')
  await click('撤销分组')
  assert.equal(await read.inputValue(),'决定，原文不动\n只是补一句')
  await click('丢弃')
  await click('确认丢弃')
  await room.waitFor({state:'detached'})
  assert.equal(await draft.inputValue(),final)
  await open()
  await note('不保留第二次摘要')
  await click('挂断')
  await click('丢弃')
  await click('取消')
  assert.equal(await read.inputValue(),'不保留第二次摘要')
  await click('丢弃')
  await click('确认丢弃')
  await room.waitFor({state:'detached'})
  assert.equal(await draft.inputValue(),final)
  if(threads){
    for(let n=0;n<2;n++){
      assert.equal(await omit.count(),1)
      await select(second)
      assert.equal(await draft.inputValue(),otherDraft)
      assert.equal(await omit.count(),0)
      await open()
      await room.locator('.roomInput textarea').waitFor()
      assert.equal(await room.locator('.roomFeed article').count(),0)
      await note('不要留下')
      await click('挂断')
      assert.equal(await read.inputValue(),'不要留下')
      await click('丢弃')
      await click('确认丢弃')
      await room.waitFor({state:'detached'})
      assert.equal(await draft.inputValue(),otherDraft)
      assert.equal(await omit.count(),0)
      await select(own)
      assert.equal(await draft.inputValue(),final)
      assert.equal(await omit.count(),1)
    }
  }
  if(threads){
    const frames=await w.evaluate(()=>window.chatFrames)
    assert.deepEqual(frames,[[own.title,''],[second.title,''],[own.title,''],
      [second.title,otherDraft],[own.title,final],[second.title,otherDraft],[own.title,final]])
  }
  const last=await init()
  assert.equal(last.chat,first.chat)
  assert.equal(last.history.length,first.history.length)
  assert.equal(await w.evaluate(()=>window.unexpectedCapture),0)
  assert.deepEqual(errors,[])
  console.log('PASS')
}catch(error){
  console.log('errors',errors)
  await w.screenshot({path:path.join(base,'failed.png')}).catch(()=>{})
  throw error
}finally{await app.close()}
