// node tests/trash-desktop.mjs [--dev | --install]
// Intercept the system trash API. Only the disposable conversation is movable.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/trash-')),project=path.join(base,'Project')
fs.mkdirSync(project)
const store=new Store(path.join(base,'TechCode'),project)
store.select('local','test-model')
store.change({autoModels:false,autoTitles:false,theme:'dark'})
store.newChat()
const chat=store.begin('示例对话',[])
chat.memory='测试记忆'
chat.turns[0].status='done'
store.save(chat)
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
try{
  const w=await app.firstWindow(),win=await app.browserWindow(w),errors=[]
  await win.evaluate(x=>x.webContents.setBackgroundThrottling(false))
  await app.evaluate(({shell},[from,to])=>{
    shell.trashItem=async target=>{
      if(process.getBuiltinModule('path').dirname(target)!==from)throw Error('Unexpected trash target')
      process.getBuiltinModule('fs').renameSync(target,to)
    }
  },[store.bin.home,path.join(base,'simulated-trash')])
  w.on('pageerror',err=>errors.push(err.message))
  w.setDefaultTimeout(8000)
  const manage=(type,data={})=>w.evaluate(a=>window.desktop.call('manage',a),{type,id:chat.id,...data})
  const click=name=>w.getByRole('button',{name,exact:true}).last().click()
  const modal=w.getByRole('dialog',{name:'将此对话移到回收站？'})
  const preview=async()=>{
    await w.locator('.convo.current .mainLink').click({button:'right'})
    await click('移到回收站')
    await modal.waitFor()
  }
  await preview()
  assert.equal(await w.evaluate(()=>document.activeElement.textContent),'取消')
  await w.keyboard.press('Enter')
  await modal.waitFor({state:'detached'})
  assert((await manage('delete')).error)
  const {value:{token}}=await manage('trashPreview')
  assert(!(await manage('rename',{title:'更名后'})).error)
  assert((await manage('delete',{token})).error)
  assert(store.get(chat.id))
  await preview()
  await modal.getByText('更名后').waitFor()
  await click('移到回收站')
  await w.getByText('已移到回收站',{exact:true}).waitFor()
  assert.equal(store.get(chat.id),null)
  assert(fs.existsSync(project))
  assert(!fs.existsSync(chat.project))
  assert.equal((await w.evaluate(()=>window.desktop.call('init'))).value.chat,null)
  await w.locator('.rail button[title="TechCode 回收站"]').click()
  const bin=w.getByRole('dialog',{name:'TechCode 回收站'})
  await bin.getByText('更名后').waitFor()
  await click('恢复对话')
  await bin.getByText('没有匹配的对话').waitFor()
  assert.equal(store.get(chat.id).memory,chat.memory)
  assert(fs.existsSync(chat.project))
  await w.keyboard.press('Escape')
  await w.locator('.convo .mainLink').filter({hasText:'更名后'}).click()
  await preview()
  await click('移到回收站')
  await w.locator('.convo .mainLink').filter({hasText:'更名后'}).waitFor({state:'detached'})
  await w.locator('.rail button[title="TechCode 回收站"]').click()
  await bin.getByText('更名后').waitFor()
  await click('移至系统回收站')
  assert((await manage('binTransfer')).error)
  await click('取消')
  await click('移至系统回收站')
  await w.getByRole('dialog',{name:'移至系统回收站'}).waitFor()
  await click('移至系统回收站')
  await bin.getByText('没有匹配的对话').waitFor()
  assert(fs.existsSync(path.join(base,'simulated-trash','records','chat.json')))
  assert.deepEqual(errors,[])
  console.log('Default cancel, stale revision rejection, empty workspace cleanup, restoration and confirmed transfer OK')
}finally{await app.close()}
