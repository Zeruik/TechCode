import { _electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { Store } from '../src/store.mjs'
fs.mkdirSync('qa',{recursive:true})
const dir=fs.mkdtempSync(path.resolve('qa/project-bin-')), project=path.join(dir,'Project')
fs.mkdirSync(project)
const data=path.join(dir,'TechCode')
const store=new Store(data,project)
store.change({autoModels:false,autoTitles:false,mode:'review',theme:'light'})
store.select('local','test-model')
const wait=async(fn,ms=90000)=>{for(const end=Date.now()+ms;Date.now()<end;){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,400))}throw Error('step timed out')}
async function launch(){
 const app=await _electron.launch({executablePath:path.resolve(process.argv[2]&&!process.argv[2].startsWith('--')?process.argv[2]:'node_modules/electron/dist/electron.exe'),args:process.argv[2]&&!process.argv[2].startsWith('--')?['--start-hidden']:['build/app','--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:dir,USERPROFILE:dir}})
 const win=await app.firstWindow({timeout:15000})
 await (await app.browserWindow(win)).evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(1000,760)})
 const button=name=>win.getByRole('button',{name,exact:true})
 const state=()=>win.evaluate(async()=> (await window.desktop.call('init',{})).value)
 return {app,win,button,state}
}
fs.writeFileSync(path.join(project,'keep.txt'),'untouched')
const one=store.begin('项目测试甲',[],{mediaInput:[{name:'sample.epro',raw:'UEsDBAA='}]})
one.turns[0].status='done';store.save(one)
store.project(project)
const two=store.begin('项目测试乙',[])
two.turns[0].status='done';two.archived=Date.now();store.save(two)
store.project(project)
store.change({memories:{[project]:'项目约定'}})
const {app,win,button,state}=await launch()
try{
 win.setDefaultTimeout(6000)
 const menu=async()=>{
   await win.locator('.projectLink .mainLink').first().click({button:'right'})
   await button('删除项目').click()
   await win.getByRole('dialog').getByText(/对话总数 2/).waitFor()
 }
 await menu()
 await button('取消').last().click()
 assert.equal(store.bin.rows().length,0)
 await menu()
 await win.getByRole('dialog').getByRole('button',{name:'删除项目'}).click()
 await wait(async()=>!(await state()).projects.length,6000)
 assert.equal(store.bin.rows().length,2)
 assert.equal((await state()).memories[project],'项目约定')
 await win.locator('.rail button[title="TechCode 回收站"]').click()
 await button('清空回收站').click()
 await button('取消').last().click()
 assert.equal(store.bin.rows().length,2)
 await button('清空回收站').click()
 await button('确认清空').click()
 await win.getByText(/已移至系统回收站 2/).waitFor()
 assert.equal(store.bin.rows().length,0)
 assert.equal(fs.readFileSync(path.join(project,'keep.txt'),'utf8'),'untouched')
 assert(!fs.existsSync(store.dir(one.id))&&!fs.existsSync(store.dir(two.id)))
 console.log('cancel, project with archived + binary, last project, batch cancel + system trash, disk and memory OK')
}finally{await app.close()}
