// Windows only. Exercise a dedicated synthetic app with a unique random
// caption. Never save a list of desktop windows, or capture other applications.
import {_electron} from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {Store} from '../src/store.mjs'
import {launchControlFixture} from './controls-windows.mjs'

assert.equal(process.platform,'win32')
const base=fs.mkdtempSync(path.resolve('qa/win-share-')),project=path.join(base,'Project'),data=path.join(base,'TechCode')
const block=process.argv.includes('--elevated')
const cancel=process.argv.includes('--cancel')
const guide=process.argv.includes('--guide')
const dev=process.argv.includes('--dev')
fs.mkdirSync(project)
const profile=new Store(data,project)
profile.change({autoModels:false,autoTitles:false,seenHighlights:'2.9.1',mode:'review',access:'ask',freshAccess:'ask',theme:cancel?'dark':'light'})
const model='qwen3.5:4b'
profile.select('local',model,{kind:'ollama',url:'http://127.0.0.1:11434',model,context:16384})
fs.writeFileSync(path.join(data,'update-state.json'),'{"auto":false,"autoDownload":false}')
const app=await _electron.launch({
  executablePath:path.resolve(dev?'node_modules/electron/dist/electron.exe':'out/TechCode/TechCode.exe'),
  args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,APPDATA:base,HOME:base,USERPROFILE:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
let target
const keys=()=>app.evaluate(({globalShortcut:g})=>[g.isRegistered('Escape'),g.isRegistered('Ctrl+Alt+F8')])
const wait=ms=>new Promise(r=>setTimeout(r,ms))
let stage='open'
try{
  const w=await app.firstWindow()
  w.setDefaultTimeout(15000)
  await (await app.browserWindow(w)).evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setBounds({x:365,y:65,width:960,height:693});x.showInactive()})
  await w.locator('.whatsNew').waitFor()
  assert.deepEqual(await keys(),[false,false])
  if(!block)target=await launchControlFixture()
  await w.locator('.whatsNew').getByRole('button',{name:'知道了',exact:true}).click()
  await w.getByRole('button',{name:'添加附件',exact:true}).click()
  await w.getByRole('button',{name:'连接应用窗口',exact:true}).click()
  const dialog=w.locator('.appPicker')
  await dialog.waitFor()
  if(block){
    await dialog.getByText(/正以管理员权限运行/).waitFor()
    assert.equal(await dialog.locator('.appList button').count(),0)
    assert.deepEqual(await keys(),[false,false])
    console.log('Elevated: clear limitation, no targets, no hotkeys.')
  }else{
    stage='picker'
    const search=dialog.getByLabel('搜索应用、窗口或显示器')
    await search.fill(target.label)
    const own=dialog.locator('.appList button').filter({hasText:target.label})
    await own.waitFor()
    assert.equal(await own.count(),1)
    await own.click()
    assert.equal(await dialog.getByRole('button',{name:'仅指引',exact:true}).getAttribute('aria-pressed'),'true')
    if(guide)await dialog.getByRole('button',{name:'连接并指引',exact:true}).click()
    else{
      await dialog.getByRole('button',{name:'允许操作',exact:true}).click()
      await dialog.getByRole('button',{name:'连接应用窗口',exact:true}).click()
    }
    stage='armed'
    const panel=w.locator('.windowSession')
    await panel.waitFor()
    const actual=await keys()
    assert(actual[1])
    if(guide)assert(!actual[0])
    assert.equal(await panel.locator('kbd').textContent(),actual[0]?'Esc':'Ctrl+Alt+F8')
    await (await app.browserWindow(w)).evaluate(x=>{x.show();x.focus()})
    await w.locator('.composer textarea').fill('点击「Increment」')
    await w.getByRole('button',{name:'发送',exact:true}).click()
    stage='asking'
    const approve=w.getByRole('region',{name:'等待确认'}).getByRole('button',{name:'允许一次',exact:true})
    await approve.waitFor({timeout:6500})
    await w.locator('.windowSession[data-phase="waiting"]').waitFor({timeout:3000})
    assert.equal((await target.state()).clicks,0)
    await panel.screenshot({path:'qa/window-status-'+(guide?'guided':cancel?'dark':'light')+'.png'})
    if(cancel){
      await panel.getByRole('button',{name:'停止共享窗口'}).click()
    }else{
      stage='inspect'
      await approve.click()
      if(guide){
        await w.locator('.windowSession[data-phase="guiding"]').waitFor({timeout:4500})
        await w.getByText(/已标出「Increment」的位置/).waitFor({timeout:5600})
      }else{
        for(let i=0;i<32;i++){
          const label=await w.getByRole('region',{name:'等待确认'}).innerText({timeout:160}).catch(()=>'')
          if(label.includes('Increment')&&/点击控件/.test(label)){stage='activate';break}
          await wait(65)
        }
        assert.equal(stage,'activate')
        await approve.click()
      }
    }
    stage='revoked'
    await panel.waitFor({state:'hidden'})
    await wait(400)
    const state=await target.state()
    assert.equal(state.clicks,cancel||guide?0:1)
    assert.equal(state.rejected,0)
    assert(state.clean)
    assert.deepEqual(await keys(),[false,false])
    console.log(JSON.stringify({guide,escapeBound:actual[0],buttonStopped:cancel,clicks:state.clicks,keysReleased:true}))
  }
}catch(error){
  console.log('Stopped at '+stage+' '+error.name+' '+(error.code||'')+' '+error.stack.split('\n').find(s=>s.includes('desktop-session-windows.'))?.split('windows.mjs:').pop())
  process.exitCode=1
}finally{
  if(process.exitCode){
    const w=await app.firstWindow()
    await w.evaluate(()=>window.desktop.call('computer',{kind:'stop'})).catch(()=>{})
    await wait(400)
  }
  await target?.close()
  const closer=setTimeout(()=>app.evaluate(({app})=>app.exit(1)).catch(()=>{}),5000)
  try{await app.close()}finally{clearTimeout(closer)}
}
