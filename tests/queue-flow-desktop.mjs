import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {randomUUID} from 'node:crypto'

fs.mkdirSync('qa',{recursive:true})
const root=fs.mkdtempSync(path.resolve('qa/queue-flow-'))
const project=path.join(root,'Project')
fs.mkdirSync(project)
const store=new Store(path.join(root,'TechCode'),project)
store.select('local','test-model')
store.change({autoModels:false,autoTitles:false})
const chat=store.begin('Synthetic receipt checks',[])
const seed=chat.turns[0]
const baseline=process.argv.includes('--baseline')
const packaged=process.argv.includes('--packaged')
const mode=baseline?'before':packaged?'packaged':'after'
Object.assign(seed,{status:'done',end:seed.at+50,items:[{kind:'text',content:'Ready'}]})
chat.followups=[{id:randomUUID(),text:'补充行程'}]
chat.paused=true
store.save(chat)
for(const restart of [false,true]){
const app=await _electron.launch({
  executablePath:packaged?path.resolve('out/TechCode/TechCode.exe'):undefined,
  args:[...(packaged?[]:[path.resolve('build/app')]),'--start-hidden','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
  env:{...process.env,USERPROFILE:root,HOME:root,APPDATA:root,LOCALAPPDATA:root,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
try{
  const w=await app.firstWindow()
  w.setDefaultTimeout(6000)
  const errors=[]
  w.on('pageerror',e=>errors.push(e.message))
  await (await app.browserWindow(w)).evaluate(win=>{if(win.isVisible())throw Error('Expected hidden window');win.webContents.setBackgroundThrottling(false)})
  await w.locator('.composerWrap textarea').first().waitFor()
  const queue=w.locator('.followList')
  const input=w.locator('.composerWrap textarea').first()
  if(restart){
    await w.getByText('Ready',{exact:true}).first().waitFor()
    assert.equal(await queue.count(),0)
    assert.equal(await input.inputValue(),'')
  }else{
    await queue.waitFor()
    const bw=await app.browserWindow(w)
    for(const [size,zoom] of [[1170,1],[860,1.25]]){
      await bw.evaluate((win,[size,zoom])=>{win.setSize(size,700);win.webContents.setZoomFactor(zoom)},[size,zoom])
      assert.equal(await bw.evaluate(win=>win.webContents.getZoomFactor()),zoom)
      await w.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
      const info=await queue.evaluate(el=>[el.offsetWidth,el.scrollWidth,el.getBoundingClientRect().bottom<=innerHeight])
      assert.ok(info[0]+2>=info[1]&&info[2],JSON.stringify(info))
      console.log(mode,size,zoom,info)
      await w.waitForTimeout(220) // let the hidden compositor paint after resizing
      const box=await w.locator('.composerWrap').boundingBox()
      const image=await bw.evaluate(async(win,{box,zoom})=>(await win.webContents.capturePage(Object.fromEntries(Object.entries(box).map(([k,v])=>[k,Math.round(v*zoom)])),{stayHidden:true})).toPNG().toString('base64'),{box,zoom})
      if(image)fs.writeFileSync(path.join(root,mode+size+'.png'),Buffer.from(image,'base64'))
    }
    if(!baseline){
      const edit=queue.getByRole('button',{name:'编辑',exact:true})
      const field=w.locator('.queueEdit')
      for(const key of ['Escape','Control+Enter','Meta+Enter']){
        await edit.click()
        await field.fill(key==='Escape'?'放弃这条':key==='Control+Enter'?'修订行程':'补充行程')
        await field.press(key)
        await field.waitFor({state:'detached'})
        assert.equal(await queue.locator('.truncate').innerText(),key==='Control+Enter'?'修订行程':'补充行程')
      }
    }
    await input.fill('已有草稿')
    const retrieve=queue.locator('[title="取回消息"],[aria-label="取回消息"]').first()
    assert.equal(await retrieve.isVisible(),!baseline)
    if(baseline)await queue.locator('summary').click()
    if(!baseline){
      // Commit a concurrent edit through the same desktop IPC, leaving the old row visible.
      const result=await w.evaluate(async args=>(await window.desktop.call('follow',args)).error||'',
        {id:chat.id,turn:seed.id,item:chat.followups[0].id,kind:'edit',expected:'补充行程',text:'更新行程'})
      assert.equal(result,'')
      await retrieve.click()
      await queue.getByText('更新行程',{exact:true}).waitFor()
      assert.equal(await input.inputValue(),'已有草稿')
      console.log('stale click preserved new text and draft')
    }
    await retrieve.click()
    await queue.waitFor({state:'detached'})
    await w.waitForFunction(text=>document.querySelector('.composerWrap textarea').value===text,baseline?'已有草稿\n补充行程':'已有草稿\n更新行程')
    await input.fill('')
    console.log(mode,'retrieve clicks',baseline?2:1,path.basename(root))
  }
  assert.deepEqual(errors,[])
  const saved=new Store(path.join(root,'TechCode'),project).get(chat.id)
  assert.equal(saved.turns.length,1)
  assert.equal(saved.followups?.length||0,0)
}finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{})}
}
