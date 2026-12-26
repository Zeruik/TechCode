// Windows, synthetic data only. Follow the exact .lnk target and arguments
// in the isolated profile. Never ask the shell to resolve a personal desktop.
import {_electron} from 'playwright-core'
import {capture} from './capture.mjs'
import {Store} from '../src/store.mjs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

assert.equal(process.platform,'win32')
const dev=process.argv.includes('--dev')
const exec=dev?path.resolve('node_modules/electron/dist/electron.exe'):
  path.resolve(process.env.TC_GUI_PACKAGE||'out/TechCode','TechCode.exe')
const prefix=dev?[path.resolve('build/app')]:[]
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version
fs.mkdirSync('qa',{recursive:true})
const root=fs.realpathSync(fs.mkdtempSync(path.resolve('qa/offline-app-')))
const p=name=>path.join(root,name)
const source=p('样例 照片'),target=p('输出 文件'),data=p('TechCode'),desktop=path.join(data,'测试 桌面')
for(const folder of [source,target])fs.mkdirSync(folder)
const photo=path.join(source,'窗边.png')
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
fs.writeFileSync(photo,bytes)
fs.writeFileSync(path.join(source,'保持原样.txt'),'仅合成样本')
const stamp=new Date(2026,2,23,12)
fs.utimesSync(photo,stamp,stamp)
const profile=new Store(data,p('project'))
profile.change({autoModels:false,autoTitles:false,seenHighlights:version,language:'zh-CN'})
profile.ledger?.close()
fs.writeFileSync(path.join(data,'update-state.json'),'{"auto":false,"autoDownload":false}')
const env={...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',
  APPDATA:root,LOCALAPPDATA:root,HOME:root,USERPROFILE:root}
delete env.NODE_OPTIONS
const app=await _electron.launch({executablePath:exec,args:[...prefix,'--start-hidden'],env})
const button=(w,name)=>w.getByRole('button',{name,exact:true}).first()
const image=(w,name)=>capture(app,w,path.join(path.basename(root),name))
let stage='start'
try{
  const page=await app.firstWindow()
  const [actual,reported]=await app.evaluate(({app})=>[app.getPath('userData'),app.getVersion()])
  assert.equal(actual,data)
  assert.equal(reported,version)
  await (await app.browserWindow(page)).evaluate(w=>w.webContents.setBackgroundThrottling(false))
  const pick=async action=>{
    const pending=app.waitForEvent('window',{timeout:20000})
    await action()
    const w=await pending
    w.setDefaultTimeout(9500)
    await w.waitForURL(/[/]local-tools\.html(?:#.*)?$/)
    await (await app.browserWindow(w)).evaluate(win=>win.webContents.setBackgroundThrottling(false))
    return w
  }
  stage='open builder'
  const builder=await pick(()=>page.locator('button[title="快应用"]').first().click({timeout:12000}))
  stage='offline preview'
  await builder.locator('.idea input').fill('帮我把图片按日期归档')
  await button(builder,'生成预览').click()
  const option=builder.getByLabel('创建桌面快捷方式')
  assert.equal(await option.count(),1)
  await option.uncheck()
  await button(builder,'试跑样例').click()
  await builder.getByText(/样例通过.*SHA-256/).waitFor()
  await builder.locator('#changes input[type=text]').fill('样品 归档')
  assert.equal(await option.isChecked(),false)
  await image(builder,'opt-out')
  await button(builder,'确认所选').click()
  await builder.getByText(/样品 归档 · 已应用/).waitFor()
  assert(!fs.existsSync(desktop)||!fs.readdirSync(desktop).length)
  stage='enable shortcut on edit'
  await builder.locator('#installed summary').first().click()
  await button(builder,'编辑').click()
  await option.check()
  await button(builder,'确认所选').click()
  await builder.getByText(/样品 归档 · 已应用/).waitFor()
  const names=fs.readdirSync(desktop)
  assert.deepEqual(names,['TechCode · 样品 归档.lnk'])
  const link=await app.evaluate(({shell},file)=>shell.readShortcutLink(file),path.join(desktop,names[0]))
  assert.equal(fs.realpathSync(link.target),fs.realpathSync(exec))
  assert.match(link.args,/^--local-tool=[0-9a-f-]{36}$/)
  assert(fs.realpathSync(link.icon).startsWith(data+path.sep))
  assert(fs.existsSync(link.icon))
  console.log('Link target and icon verified, explicit test profile')
  const request=async()=>{
    const proc=spawn(exec,[...prefix,link.args,'--start-hidden'],{env,windowsHide:true,stdio:'ignore'})
    const [rc]=await once(proc,'exit')
    assert.equal(rc,0)
  }
  stage='invoke exact shortcut argument'
  const tool=await pick(request)
  await tool.getByText('样品 归档',{exact:true}).first().waitFor()
  // Provide only our two synthetic folders to the native picker.
  await app.evaluate(({dialog},folders)=>{
    dialog.showOpenDialog=async(_win,opt)=>{
      if(!opt.properties.includes('openDirectory')||!folders.length)throw Error('unexpected picker')
      return {canceled:false,filePaths:[folders.shift()]}
    }
  },[source,target])
  stage='select folders'
  for(const [slot,folder] of [['input',source],['output',target]]){
    const area=tool.locator('[data-drop='+slot+']')
    await area.click()
    await area.filter({hasText:path.basename(folder)}).waitFor()
  }
  await button(tool,'预览结果').click()
  const write=button(tool,'确认写入 1 项')
  await write.waitFor()
  assert.deepEqual(fs.readdirSync(target),[])
  stage='capturing preview'
  await image(tool,'preview')
  stage='save and verify'
  await write.click()
  await tool.getByText('核对通过 1 / 1',{exact:true}).waitFor()
  await image(tool,'readback')
  const listed=()=>fs.readdirSync(target,{recursive:true}).filter(q=>fs.statSync(path.join(target,q)).isFile())
  const outputs=listed()
  assert.equal(outputs.length,1)
  assert.match(outputs[0],/2026-03-23[\\/]窗边\.png$/)
  const out=path.join(target,outputs[0])
  assert.deepEqual(fs.readFileSync(out),bytes)
  assert.deepEqual(fs.readFileSync(photo),bytes)
  const id=fs.statSync(out,{bigint:true})
  stage='second preview'
  await button(tool,'预览结果').click()
  await tool.getByText('核对通过 1 / 1',{exact:true}).waitFor()
  await tool.waitForTimeout(550)
  assert.deepEqual(listed(),outputs)
  assert.equal(fs.statSync(out,{bigint:true}).mtimeNs,id.mtimeNs)
  assert.equal(await write.count(),0)
  console.log('PASS',version,path.basename(root),'offline gallery, no shortcut until requested, 1 source = 1 copy, no replay')
}catch(e){
  console.error('Failure at',stage,path.basename(root))
  const current=app.windows().at(-1)
  if(current)await image(current,'error').catch(()=>{})
  throw e
}finally{
  await app.close()
}
