// Exercise the project-only demonstration flow through the desktop UI.
// Seed only synthetic inputs. Do not use a model or the installed profile.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {highlightsVersion} from '../src/release-info.mjs'
import {unpack,repack,sha} from '../src/office-parts.mjs'
import {deck} from './layout-deck.mjs'

fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync.native(fs.mkdtempSync(path.resolve('qa/layout-review-')))
const project=path.join(base,'巡展 排版'),data=path.join(base,'TechCode')
fs.mkdirSync(project)
const store=new Store(data,project)
store.project(project)
store.change({autoModels:false,autoTitles:false,language:'zh-CN',seenHighlights:highlightsVersion,mode:'review',access:'ask'})
store.ledger?.close()
const lesson='位置示例.pptx',target='新稿.pptx'
const inputs=new Map([[lesson,deck(['square'])],[target,deck(undefined,{fourThree:true})]])
if(process.argv.includes('--alternate')){
  const parts=unpack(inputs.get(target))
  function replace(page,before,after){
    const key='ppt/slides/slide'+page+'.xml'
    const src=parts[key].toString()
    assert.equal(src.split(before).length,2)
    parts[key]=Buffer.from(src.replace(before,after))
  }
  replace(4,'noMove="1"','noMove=" true "')
  replace(5,'<a:srcRect l="24000"/>','')
  replace(5,'<a:fillRect/>','<a:fillRect l="-20000"/>')
  inputs.set(target,repack(parts))
}
const appIndex=process.argv.indexOf('--candidate')
const executablePath=appIndex>0?fs.realpathSync.native(process.argv[appIndex+1]):undefined
if(executablePath)assert.equal(path.basename(executablePath),'TechCode.exe')
for(const [name,bytes] of inputs)fs.writeFileSync(path.join(project,name),bytes)
const outputs=()=>fs.readdirSync(project).filter(n=>n.endsWith('.pptx')&&!inputs.has(n))
const errors=[]
console.log(path.basename(base),'sources',sha(inputs.get(lesson)),sha(inputs.get(target)))
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|windir|path|comspec|TEMP|TMP|ProgramData|ProgramFiles|PATHEXT|SystemDrive)$/i.test(k)))
Object.assign(env,{HOME:base,USERPROFILE:base,APPDATA:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'})
let result
for(const step of ['teach','choose','approve','read']){
  const app=await _electron.launch({executablePath,args:[...(executablePath?[]:[path.resolve('build/app')]),'--start-hidden','--mute-audio'],env})
  const w=await app.firstWindow()
  try{
    w.setDefaultTimeout(8500)
    w.on('pageerror',e=>errors.push(e.message))
    const win=await app.browserWindow(w)
    await win.evaluate((x,width)=>{x.webContents.setBackgroundThrottling(false);x.setSize(width,770)},step==='choose'?977:1220)
    await w.emulateMedia({reducedMotion:'reduce'})
    await w.locator('.composer textarea').waitFor()
    const state=(await w.evaluate(()=>window.desktop.call('init'))).value
    assert.equal(state.dir,data)
    assert.equal(state.project,project)
    const panel=w.locator('.rDesk')
    const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
    const click=name=>button(panel,name).click()
    const snap=async name=>{
      await w.waitForTimeout(120)
      await panel.screenshot({path:path.join(base,name+'.png')})
      assert(!await panel.evaluate(p=>p.scrollWidth>p.clientWidth+2))
    }
    if(!await w.locator('.filepanel').isVisible())await button(w,'项目文件与改动').click()
    const name=step==='teach'?lesson:target
    await w.locator('.entry').getByRole('button',{name,exact:true}).click()
    await w.locator('.intentToggle').click()
    await panel.locator('.rPage').waitFor()
    if(step==='teach'){
      await panel.locator('.rRow').filter({hasText:'#7'}).click()
      await panel.getByRole('textbox',{name:'移动指令'}).fill('右移 5 mm')
      await click('预览差异')
      await click('从这次移动提取规则')
      await panel.locator('.layoutTool input').waitFor()
      assert.equal(await panel.locator('.layoutTool input').inputValue(),'1.4764')
      await click('保存为项目规则')
      await panel.getByText('规则已保存在本项目',{exact:true}).waitFor()
      await snap('lesson')
      await click('取消预览')
      await panel.locator('.rReview').waitFor({state:'detached'})
    }else if(step==='choose'){
      await click('图片排版规则')
      await click('从此页预演最多 12 页')
      const list=panel.locator('.layoutList')
      await list.waitFor()
      assert.equal(await list.locator('label').count(),12)
      assert.equal(await list.locator('.layoutSkip').count(),8)
      assert.equal(await list.locator('input:checked').count(),0)
      assert(await button(panel,'核对所选修改 · 0').isDisabled())
      const reasons=await list.locator('label').allInnerTexts()
      for(const [index,message] of [[2,'没有图片'],[3,'图片受保护'],[4,'复杂版式或裁剪'],[5,'标题或正文需核对']])
        assert.ok(reasons[index].includes(message),reasons[index])
      console.log('preview',reasons.map(t=>t.replace(/\s+/g,' ')).join(' | '))
      await snap('survey')
      const boxes=list.locator('input')
      const names=await boxes.evaluateAll(ns=>ns.map(e=>e.getAttribute('aria-label').split(' ')[0]))
      assert.deepEqual(names,['P1','P2','P11','P12'])
      for(const n of [0,1,3])await boxes.nth(n).check()
      await click('核对所选修改 · 3')
      await panel.locator('.layoutChanges').waitFor()
      await snap('selection')
    }else if(step==='approve'){
      assert.deepEqual(outputs(),[])
      const review=panel.locator('.rReview')
      const text=await review.innerText()
      assert(text.includes('P1 · #')&&text.includes('P2 · #')&&text.includes('P12 · #')&&!text.includes('P11 · #'))
      assert.equal(await button(panel,'手机核对').count(),0)
      await snap('decision')
      await click('确认并另存')
    }
    if(['approve','read'].includes(step)){
      await panel.locator('.rResult').getByText('已另存并读回',{exact:true}).waitFor()
      await snap(step)
      assert.equal(outputs().length,1)
      const bytes=fs.readFileSync(path.join(project,outputs()[0]))
      if(result)assert.equal(sha(bytes),result)
      result=sha(bytes)
      const before=unpack(inputs.get(target)),after=unpack(bytes)
      const allowed=new Map([[1,1080000],[2,1116000],[12,1476000]].map(([n,x])=>['ppt/slides/slide'+n+'.xml',x]))
      assert.deepEqual(Object.keys(after).sort(),Object.keys(before).sort())
      for(const [part,original] of Object.entries(before)){
        const x=allowed.get(part)
        if(x){
          const needle='x="'+x+'"'
          const text=Buffer.from(original).toString()
          assert.equal(text.split(needle).length,2)
          assert.equal(Buffer.from(after[part]).toString(),text.replace(needle,'x="'+(x+135000)+'"'))
        }else assert.deepEqual(Buffer.from(after[part]),Buffer.from(original))
      }
      console.log(step,outputs()[0],result,Object.keys(before).length,'parts')
    }else assert.deepEqual(outputs(),[])
    for(const [name,bytes] of inputs)assert.deepEqual(fs.readFileSync(path.join(project,name)),Buffer.from(bytes))
    assert.deepEqual(errors,[])
    console.log(step,'ok')
  }catch(e){
    await w.screenshot({path:path.join(base,step+'-error.png')}).catch(()=>{})
    console.log('page errors',errors)
    throw e
  }finally{await app.close()}
}
console.log('PASS')
