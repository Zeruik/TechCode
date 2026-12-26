// Use only a throwaway profile, a synthetic deck and a local catalog-only
// model address. The explicit move goes through the real chat command.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {highlightsVersion} from '../src/release-info.mjs'
import {repack,unpack,sha} from '../src/office-parts.mjs'
import {sample,request,p2,change} from './picture-fixture.mjs'

fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync.native(fs.mkdtempSync(path.resolve('qa/picture-handoff-')))
const project=path.join(base,'隔离 样稿'),data=path.join(base,'TechCode')
fs.mkdirSync(project)
const profile=new Store(data,project),model='qa:1b'
const offline=process.argv.includes('--offline')
const races=process.argv.includes('--races')
const separateAxis=races||process.argv.includes('--independent-axis')
const appIndex=process.argv.indexOf('--candidate')
const executablePath=appIndex>0?fs.realpathSync.native(process.argv[appIndex+1]):undefined
if(executablePath)assert.equal(path.basename(executablePath),'TechCode.exe')
const requests=[],blob=path.join(base,'sha256-'+sha('test fixture'))
fs.writeFileSync(blob,'test fixture')
const server=http.createServer((req,res)=>{
  requests.push(req.url)
  const details={family:'qwen',format:'gguf',parameter_size:'1B'}
  if(req.url==='/api/tags')res.end(JSON.stringify({models:offline?[]:[{name:model,model,details,size:2500000}]}))
  else if(req.url==='/api/show')res.end(JSON.stringify({details,modelfile:'FROM '+blob,capabilities:['tools']}))
  else if(req.url==='/api/version')res.end('{"version":"0.13.0"}')
  else{res.writeHead(400);res.end()}
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
server.unref()
profile.project(project)
profile.select('local',model,{kind:'ollama',model,context:8192,url:'http://127.0.0.1:'+server.address().port})
profile.change({autoModels:true,autoTitles:false,language:'zh-CN',seenHighlights:highlightsVersion,mode:'review',access:'ask'})
profile.ledger?.close()
const name='海岸样稿.pptx'
const file=path.join(project,name),parts=sample({visible:true})
const original=repack(parts)
fs.writeFileSync(file,original)
console.log(path.basename(base),'original',sha(original))
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|windir|path|comspec|TEMP|TMP|ProgramData|ProgramFiles|PATHEXT|SystemDrive)$/i.test(k)))
Object.assign(env,{HOME:base,USERPROFILE:base,APPDATA:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'})
const decks=()=>fs.readdirSync(project).filter(n=>n.endsWith('.pptx')&&!n.startsWith('~$'))
const errors=[]
let edited
for(const step of offline?['local']:['hold','continue','receipt']){
  const app=await _electron.launch({executablePath,args:[...(executablePath?[]:[path.resolve('build/app')]),'--start-hidden','--mute-audio'],env})
  const w=await app.firstWindow()
  try{
    w.setDefaultTimeout(10000)
    w.on('pageerror',e=>errors.push(e.message))
    const win=await app.browserWindow(w)
    await win.evaluate((x,width)=>{x.webContents.setBackgroundThrottling(false);x.setSize(width,735)},step==='continue'?942:1200)
    await w.emulateMedia({reducedMotion:'reduce'})
    const input=w.locator('.composer textarea')
    await input.waitFor()
    const state=(await w.evaluate(()=>window.desktop.call('init'))).value
    assert.equal(state.dir,data)
    assert.equal(state.project,project)
    const click=(scope,name)=>scope.getByRole('button',{name,exact:true}).click()
    const panel=w.locator('.rDesk')
    const snap=async name=>{
      await panel.waitFor()
      await w.waitForTimeout(150)
      await panel.screenshot({path:path.join(base,name+'.png')})
      assert.equal(await panel.evaluate(p=>p.scrollWidth>p.clientWidth+2),false)
    }
    if(offline){
      await input.fill('请解释如何给图片换位置')
      assert.equal(await w.getByRole('button',{name:'在本机预览'}).count(),0)
      await input.fill(request)
      await click(w,'在本机预览')
      const edit=panel.getByRole('textbox',{name:'移动指令'})
      await edit.waitFor()
      assert.equal(await edit.inputValue(),'右移5毫米')
      assert.equal(await input.inputValue(),request)
      const before=(await w.evaluate(()=>window.desktop.call('init'))).value
      assert.equal(before.history.length,0)
      assert.deepEqual(decks(),[name])
      await click(panel,'预览差异')
      await snap('offline')
      await click(panel,'我来改')
      const renamed=path.join(project,'temporary.pptx')
      fs.renameSync(file,renamed)
      await click(panel.locator('.rTitle'),'刷新预览')
      await panel.getByText(/无法读取原稿或目标页/).waitFor()
      await snap('missing')
      await click(panel,'取消预览')
      await panel.getByRole('button',{name:'取消预览'}).waitFor({state:'detached'})
      assert.equal(await input.inputValue(),request)
      assert.deepEqual(fs.readFileSync(renamed),original)
      assert.equal(decks().length,1)
      assert.deepEqual(errors,[])
      continue
    }
    if(step==='hold'){
      await w.getByRole('button',{name:/本机接口/}).waitFor()
      await input.fill(request)
      await input.press('Enter')
    }
    await click(w,'查看意图锁预览')
    await panel.waitFor()
    if(step==='hold'){
      await panel.getByRole('button',{name:'我来改'}).waitFor()
      await snap('offer')
      await click(panel,'我来改')
      await panel.getByText('已暂停本次另存',{exact:true}).waitFor()
      await snap('held')
      assert.equal(await panel.getByRole('button',{name:'确认并另存'}).count(),0)
      assert.deepEqual(decks(),[name])
      assert.deepEqual(original,fs.readFileSync(file))
    }
    if(step==='continue'){
      await panel.getByText('已暂停本次另存',{exact:true}).waitFor()
      await panel.getByText(/现稿中改过的文本框/).waitFor()
      assert.deepEqual(await panel.locator('.rPositions dd').allTextContents(),['40 mm','40 mm','45 mm'])
      if(separateAxis){
        const kept=panel.locator('.rChanged').getByText(/保留现稿的另一方向/)
        await kept.waitFor()
        assert.match(await kept.innerText(),/Y .*→ 117 mm/)
      }
      await snap('returned')
      if(races){
        // A different editor saves between checks. Keep the file instance and
        // test the object identity, not just a missing path or a different inode.
        for(const [label,from,to,why] of [
          ['same-axis','x="1440000"','x="1260000"','图片或位置已被修改'],
          ['renamed','id="7" name="card"','id="7" name="Other"','图片或位置已被修改'],
          ['id-reused','id="7" name="card"','id="97" name="card"','找不到原来的图片']
        ]){
          const probe=unpack(edited)
          change(probe,p2,from,to)
          const now=repack(probe)
          fs.writeFileSync(file,now)
          await click(panel.locator('.rChanged'),'刷新预览')
          await panel.locator('.rChanged').getByText(new RegExp(why)).waitFor()
          if(label==='same-axis')assert.deepEqual(await panel.locator('.rPositions dd').allTextContents(),['40 mm','35 mm','45 mm'])
          assert.equal(await panel.getByRole('button',{name:/确认并另存|按新底稿预览/}).count(),0)
          assert.deepEqual(fs.readFileSync(file),now)
          assert.deepEqual(decks(),[name])
          await snap(label)
          console.log(label,sha(now),'blocked')
          fs.writeFileSync(file,edited)
          await click(panel.locator('.rChanged'),'刷新预览')
          await panel.getByRole('button',{name:'按新底稿预览'}).waitFor()
        }
      }
      const owner=path.join(project,'~$'+name)
      fs.writeFileSync(owner,'test',{flag:'wx'})
      await click(panel,'按新底稿预览')
      await panel.locator('.rIssue').getByText(/正在编辑/).waitFor()
      assert.deepEqual(decks(),[name])
      fs.unlinkSync(owner)
      await click(panel.locator('.rChanged'),'刷新预览')
      await panel.locator('.rIssue').waitFor({state:'detached'})
      await click(panel,'按新底稿预览')
      await panel.getByRole('button',{name:'确认并另存'}).waitFor()
      assert.deepEqual(decks(),[name])
      await snap('fresh')
      if(races){
        const probe=unpack(edited)
        change(probe,p2,'x="1440000"','x="1224000"')
        const late=repack(probe)
        fs.writeFileSync(file,late)
        await click(panel,'确认并另存')
        await panel.locator('.rChanged').getByText(/图片或位置已被修改/).waitFor()
        assert.deepEqual(await panel.locator('.rPositions dd').allTextContents(),['40 mm','34 mm','45 mm'])
        assert.equal(await panel.getByRole('button',{name:/确认并另存|按新底稿预览/}).count(),0)
        assert.deepEqual(decks(),[name])
        assert.deepEqual(fs.readFileSync(file),late)
        await snap('late-write')
        console.log('late-write',sha(late),'blocked')
        // A third manual save restores X and updates the title. This is a
        // distinct baseline. A new preview and confirmation are mandatory.
        change(parts,p2,'Field notes','Morning light')
        edited=repack(parts)
        fs.writeFileSync(file,edited)
        await click(panel.locator('.rChanged'),'刷新预览')
        await click(panel,'按新底稿预览')
        await panel.getByRole('button',{name:'确认并另存'}).waitFor()
        assert.deepEqual(decks(),[name])
        await snap('last-preview')
      }
      await click(panel,'确认并另存')
    }
    if(step!=='hold'){
      await panel.locator('.rResult').getByText('已另存并读回',{exact:true}).waitFor()
      await snap(step)
      assert.equal(decks().length,2)
      const copy=fs.readFileSync(path.join(project,decks().find(n=>n!==name))),changed=unpack(copy)
      assert.deepEqual(edited,fs.readFileSync(file))
      assert.deepEqual(Object.keys(changed).sort(),Object.keys(parts).sort())
      for(const key of Object.keys(parts)){
        const expected=key===p2?Buffer.from(parts[key].toString().replace('x="1440000"','x="1620000"')):parts[key]
        assert.deepEqual(changed[key],expected)
      }
      console.log(step,'base',sha(edited),'copy',sha(copy),'parts',Object.keys(changed).length)
    }
    assert.deepEqual(errors,[])
  }catch(e){
    await w.screenshot({path:path.join(base,step+'-error.png')}).catch(()=>{})
    console.log('page errors',errors)
    throw e
  }finally{await app.close()}
  if(step==='hold'){
    change(parts,p2,'Board','Field notes')
    if(separateAxis)change(parts,p2,'y="4000000"','y="4212000"')
    edited=repack(parts)
    fs.writeFileSync(file,edited)
  }
}
server.close()
assert.equal(requests.filter(url=>url==='/api/chat').length,0)
console.log('PASS')
