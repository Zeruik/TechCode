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
const chat=store.begin('示例对话',[])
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
      if(target!==from)throw Error('Unexpected trash target')
      process.getBuiltinModule('fs').renameSync(from,to)
    }
  },[store.dir(chat.id),path.join(base,'simulated-trash')])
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
  assert(fs.existsSync(path.join(base,'simulated-trash','chat.json')))
  assert.equal((await w.evaluate(()=>window.desktop.call('init'))).value.chat,null)
  assert.deepEqual(errors,[])
  console.log('In-app trash dialog, default cancel, stale revision rejection and active chat reset OK')
}finally{await app.close()}
