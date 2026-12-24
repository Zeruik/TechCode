// Two explicit links, a look-alike and a revision race, all in a private
// local test profile. The test never opens a user's office application.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {highlightsVersion} from '../src/release-info.mjs'
import {unpack,sha} from '../src/office-parts.mjs'
import {linkedBook} from './cell-links-book.mjs'
import {makeOffice} from '../src/create-office.mjs'
import {inspectOffice} from '../src/office-intent.mjs'

fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync.native(fs.mkdtempSync(path.resolve('qa/cell-review-')))
const project=path.join(base,'测试 展台'),data=path.join(base,'TechCode')
fs.mkdirSync(project)
const profile=new Store(data,project)
profile.project(project)
profile.change({autoModels:false,autoTitles:false,language:'zh-CN',seenHighlights:highlightsVersion,mode:'review',access:'ask'})
profile.ledger?.close()
const name='巡展.pptx',book='统计.xlsx'
const file=path.join(project,name),workbook=path.join(project,book)
const original=makeOffice({file_path:name,slides:['73','73','73'].map(title=>({title}))}).bytes
const write=(n,options)=>fs.writeFileSync(workbook,linkedBook(n,options))
fs.writeFileSync(file,original)
write(73)
console.log(path.basename(base),'original',sha(original))
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|windir|path|comspec|TEMP|TMP|ProgramData|ProgramFiles|PATHEXT|SystemDrive)$/i.test(k)))
Object.assign(env,{HOME:base,USERPROFILE:base,APPDATA:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'})
const decks=()=>fs.readdirSync(project).filter(n=>n.endsWith('.pptx'))
const errors=[]
for(const step of ['bind','check','commit']){
  if(step==='check')write(81)
  const app=await _electron.launch({args:[path.resolve('build/app'),'--start-hidden','--mute-audio'],env})
  const w=await app.firstWindow()
  try{
    w.setDefaultTimeout(7500)
    w.on('pageerror',e=>errors.push(e.message))
    const win=await app.browserWindow(w)
    await win.evaluate((x,width)=>{x.webContents.setBackgroundThrottling(false);x.setSize(width,756)},step==='check'?955:1240)
    await w.emulateMedia({reducedMotion:'reduce'})
    const panel=w.locator('.rDesk')
    const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
    const click=async(scope,name)=>button(scope,name).click()
    const snap=async name=>{
      await panel.waitFor()
      await w.waitForTimeout(150)
      await panel.screenshot({path:path.join(base,name+'.png')})
      assert(!await panel.evaluate(p=>p.scrollWidth>p.clientWidth+2))
    }
    await w.locator('.composer textarea').waitFor()
    const state=(await w.evaluate(()=>window.desktop.call('init'))).value
    assert.equal(state.dir,data)
    assert.equal(state.project,project)
    if(!await w.locator('.filepanel').isVisible())await click(w,'项目文件与改动')
    await w.locator('.entry').filter({hasText:name}).first().click()
    await w.locator('.intentToggle').click()
    await panel.locator('.rPage').waitFor()
    if(step==='bind'){
      for(let i=1;i<=2;i++){
        if(i===2)await click(panel,'下一页')
        await panel.locator('.rPage b').filter({hasText:i+' / 3'}).waitFor()
        await panel.locator('.rRow').filter({hasText:'73'}).first().click()
        const fields=panel.locator('.cellSource')
        await fields.locator('summary').click()
        await fields.locator('input').first().fill(book)
        await fields.locator('input').last().fill(i===1?'B1':'C1')
        await click(fields,'读取单元格')
        await click(fields,'保留文字并关联')
        await fields.getByText('已关联',{exact:true}).waitFor()
      }
      await panel.locator('.cellHead').click()
      await click(panel,'核对数据')
      await panel.locator('.cellTrace[data-state=same]').nth(1).waitFor()
      await snap('linked')
      assert.deepEqual(decks(),[name])
    }else{
      await panel.locator('.cellHead').click()
      assert.equal(await panel.locator('.cellDelta').count(),0)
      const second=panel.locator('.cellTrace').filter({hasText:'幻灯片 2'})
      const refresh=async n=>{
        await click(panel,'核对数据')
        await second.locator('dd').filter({hasText:String(n)}).waitFor()
        const all=panel.locator('.cellTrace')
        assert.equal(await all.count(),2)
        for(let i=0;i<2;i++)assert.deepEqual(await all.nth(i).locator('dd').allTextContents(),['73',String(n)])
      }
      if(step==='check'){
        for(const [state,options] of [['style',{color:'FFB32325'}],['formula',{formula:true}]]){
          write(73,options)
          await click(panel,'核对数据')
          await panel.locator('.cellTrace[data-state='+state+']').filter({hasText:'幻灯片 2'}).waitFor({timeout:8000})
          const first=panel.locator('.cellTrace').filter({hasText:'幻灯片 1'})
          assert.equal(await first.getAttribute('data-state'),'other')
          assert.equal(await panel.locator('.cellTrace').count(),2)
          assert.equal(await panel.locator('.cellDelta').count(),0)
          assert.deepEqual(decks(),[name])
          await snap(state)
          console.log('selective',state,sha(fs.readFileSync(workbook)))
        }
        write(81)
        await refresh(81)
        await snap('affected')
        write(84)
        await click(second,'核对差异')
        await panel.locator('.cellMap [role=alert]').waitFor()
        assert.equal(await panel.locator('.cellDelta').count(),0)
        assert.equal(await panel.locator('.cellTrace[data-state=unknown]').count(),2)
        assert.equal(await panel.locator('.rReview').count(),0)
        await snap('invalid')
        await refresh(84)
        await click(second,'核对差异')
        await panel.locator('.cellSample strong').filter({hasText:'84'}).waitFor()
        write(88)
        await click(panel,'预览表格替换')
        await panel.locator('.cellSource [role=status]').filter({hasText:'数据来源'}).waitFor()
        await panel.locator('.cellDelta').first().waitFor({state:'detached'})
        assert.equal(await button(panel,'取消预览').count(),0)
        assert.deepEqual(decks(),[name])
      }
      await refresh(step==='check'?88:91)
      await click(second,'核对差异')
      await click(panel,'预览表格替换')
      await panel.locator('.cellCaption').waitFor()
      assert.equal(await button(panel,'手机核对').count(),0)
      if(step==='check'){
        write(91)
        await click(panel,'确认并另存')
        await panel.locator('.rChanged').filter({hasText:'表格已改变'}).waitFor()
        await snap('stale')
        assert.deepEqual(decks(),[name])
        await click(panel,'取消预览')
        await panel.locator('.cellHead').waitFor()
      }else{
        const digest=sha(fs.readFileSync(workbook))
        await snap('fresh')
        await click(panel,'确认并另存')
        await panel.locator('.rResult').getByText('已另存并读回',{exact:true}).waitFor()
        await snap('verified')
        assert.equal(decks().length,2)
        assert.equal(sha(fs.readFileSync(workbook)),digest)
        const copy=fs.readFileSync(path.join(project,decks().find(n=>n!==name)))
        const before=unpack(original),after=unpack(copy)
        assert.deepEqual(Object.keys(after).sort(),Object.keys(before).sort())
        for(const part of Object.keys(before)){
          const source=Buffer.from(before[part])
          const expected=part==='ppt/slides/slide2.xml'?Buffer.from(source.toString().replace('>73<','>91<')):source
          assert.deepEqual(Buffer.from(after[part]),expected)
        }
        const read=page=>inspectOffice(copy,'pptx',page).items.find(r=>r.edit==='replace').text
        assert.deepEqual([1,2,3].map(read),['73','91','73'])
        console.log('copy',sha(copy),'parts',Object.keys(after).length)
      }
    }
    assert.deepEqual(Buffer.from(original),fs.readFileSync(file))
    assert.deepEqual(errors,[])
    console.log(step,'ok')
  }catch(e){
    await w.screenshot({path:path.join(base,step+'-error.png')}).catch(()=>{})
    console.log('page errors',errors)
    throw e
  }finally{await app.close()}
}
console.log('PASS')
