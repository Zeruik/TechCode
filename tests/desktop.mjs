import {capture} from './capture.mjs'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/window-'))
const data=path.join(base,'TechCode'),root=path.join(base,'项目','TechCode')
fs.mkdirSync(root,{recursive:true})
const store=new Store(data,root)
store.project(root)
store.change({autoModels:false,freshAccess:'ask',access:'ask'})
const setup=process.argv.includes('--install')?(process.env.TECHCODE_EXE||path.resolve('../TechCode.exe')):process.argv.includes('--bundle')?path.resolve('out/TechCode/TechCode.exe'):null
const errors=[]
async function open(){
  const opts={args:setup?['--start-hidden']:[path.resolve('build/app'),'--start-hidden'],env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1'},timeout:30000}
  if(setup)opts.executablePath=setup
  const e=await _electron.launch(opts)
  const w=await e.firstWindow()
  await w.emulateMedia({reducedMotion:'reduce'})
  await e.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false))
  w.on('pageerror',m=>{errors.push(m.message);console.log('UI error',m.message)})
  w.on('console',m=>{if(m.type()==='error'){console.log('console error',m.text())}})
  w.setDefaultTimeout(9000)
  return {e,w}
}
let {e,w}=await open()
const rpc=(op,data)=>w.evaluate(([x,y])=>window.desktop.call(x,y),[op,data])
const boot=async()=>{
  const init=await rpc('init')
  assert(!init.error,init.error)
  await w.locator('.engine .on').waitFor({timeout:18000})
  assert.equal(init.value.dir,data)
  console.log('Ready', (await rpc('init')).value.engine)
}
try{
  await boot()
  fs.writeFileSync(path.join(root,'.mcp.json'),'{//配置解析测试\n"mcpServers":{"tc-config-probe":{"disabled":true,},},}')
  const scan=await rpc('scan')
  assert(scan.value?.some(row=>row.name==='tc-config-probe'&&row.reason==='来源配置已禁用'),scan.error||'JSONC plugin not detected')
  console.log('Bundled JSONC scanner OK')
  if(process.argv.includes('--network')){
    const codes=await e.evaluate(async({net})=>Promise.all(['https://api.openai.com/v1/models','https://api.deepseek.com/models'].map(async url=>{
      try{
        const r=await net.fetch(url,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(12000),bypassCustomProtocolHandlers:true})
        return [url,r.status]
      }catch(err){return [url,String(err.message)]}
    })))
    console.log('Reachability only, no credentials sent:',codes)
  }
  const fakeKeys={deepseek:'sk-'+'e'.repeat(32),openai:'sk-proj-'+'0'.repeat(40)}
  const ini=(await rpc('init')).value
  for(const [id,key] of Object.entries(fakeKeys)){
    const save=await rpc('save',{id,key,model:ini.models[id]})
    assert(!save.error,save.error)
    assert(!JSON.stringify(save).includes(key))
    const bytes=fs.readFileSync(path.join(data,'vault.json'),'utf8')
    assert(!bytes.includes(key))
    const check=await e.evaluate(async({safeStorage},{id,b64,k})=>JSON.parse((await safeStorage.decryptStringAsync(Buffer.from(b64,'base64'))).result).key===k,{id,b64:JSON.parse(bytes)[id],k:key})
    assert(check)
  }
  assert((await rpc('save',{id:'openai',key:'key_tracking_id',model:'gpt-6.2-sol'})).error)
  console.log('Windows credential encryption OK')
  if(!process.argv.includes('--quick'))await uiTests()
  assert.deepEqual(errors,[])
}finally{
  for(const j of (await rpc('init').catch(()=>({}))).value?.pool||[])await rpc('stop',{id:j.id})
  await new Promise(r=>setTimeout(r,400))
  await e.close()
}

async function uiTests(){
  const button=name=>w.getByRole('button',{name,exact:true})
  const text=message=>w.getByText(message,{exact:true})
  const screenshot=fname=>capture(e,w,fname)
  const send=async msg=>{
    await w.locator('textarea').fill(msg)
    await button('发送').click()
  }
  const idle=async()=>{
    await w.waitForFunction(()=>document.querySelector('.send[aria-label="发送"]')&&document.querySelector('article'),null,{timeout:205000})
    const s=(await rpc('init')).value
    assert.equal(s.current.turns.at(-1).status,'done',JSON.stringify(s.current.turns.at(-1)))
    return s
  }
  const model=async name=>{
    await button('切换模型').click()
    await text(name).last().click()
  }
  await screenshot('home')
  await button('切换模型').click()
  await screenshot('menu')
  await w.keyboard.press('Escape')
  await button('模型连接').click()
  await w.getByRole('tab',{name:/GPT/}).click()
  await screenshot('api')
  await button('关闭').click()
  await w.reload()
  await boot()
  await model('GPT')
  assert.equal((await rpc('init')).value.provider,'openai')
  await model('DeepSeek')
  assert.equal((await rpc('init')).value.provider,'deepseek')
  await button('思考模式').click()
  await screenshot('effort')
  await w.locator('.effortPop').getByRole('slider').press('End')
  await w.keyboard.press('Escape')
  assert.equal((await rpc('init')).value.effort['deepseek/deepseek-flash'],'max')
  await button('切换模型').click()
  await button('DeepSeek 模型列表').click()
  await text('deepseek-v4-pro').click()
  assert.equal((await rpc('init')).value.models.deepseek,'deepseek-v4-pro')
  await model('本地模型')
  const skills=path.join(root,'.agents','skills','sample')
  fs.mkdirSync(skills,{recursive:true})
  fs.writeFileSync(path.join(skills,'SKILL.md'),'---\nname: 阅读示例\n---\n用中文回答。')
  await button('插件与技能').click()
  await button('引用 阅读示例').waitFor()
  await screenshot('extensions')
  await button('引用 阅读示例').click()
  await button('已选 1 项 · 完成').click()
  await button('移除 阅读示例').click()
  await button('设置').click()
  await button('深色').click()
  await button('关闭').click()
  await w.waitForFunction(()=>getComputedStyle(document.documentElement).backgroundColor==='rgb(32, 32, 31)')
  await screenshot('dark')
  const window=await e.browserWindow(w)
  await window.evaluate(win=>win.setSize(765,575))
  await screenshot('small')
  await button('项目文件与改动').click()
  await screenshot('small-panel')
  await button('收起项目面板').click()
  await window.evaluate(win=>win.setSize(1320,861))
  await button('设置').click()
  await button('浅色').click()
  await button('关闭').click()
  console.log('Theme, window size and model switching OK')
  if(process.argv.includes('--look'))return
  fs.writeFileSync(path.join(root,'编号.txt'),'项目编号是 RC-5178')
  await button('项目文件与改动').click()
  await w.locator('.entry').filter({hasText:'编号.txt'}).hover()
  await button('引用 编号.txt').click()
  await button('收起项目面板').click()
  await button('逐项确认').click()
  await text('只读分析').click()
  await send('用 Read 工具读取我引用的 编号.txt，告诉我项目编号。')
  await w.locator('article').waitFor()
  let s=await idle()
  assert.match(await w.locator('.markdown').last().innerText(),/5178/)
  assert.equal(s.current.turns[0].files[0],'编号.txt')
  const {session,id}=s.current
  console.log('Real local read from window OK')
  await e.close()
  ;({e,w}=await open())
  await boot()
  s=(await rpc('init')).value
  assert.equal(s.current.id,id);assert.equal(s.current.session,session);assert(s.saved.deepseek)
  for(const [k,ciphertext] of Object.entries(JSON.parse(fs.readFileSync(path.join(data,'vault.json'))))){
    const ok=await e.evaluate(async({safeStorage},{k,ciphertext})=>JSON.parse((await safeStorage.decryptStringAsync(Buffer.from(ciphertext,'base64'))).result).id===k,{k,ciphertext})
    assert(ok)
  }
  await model('DeepSeek')
  s=(await rpc('init')).value
  assert.equal(s.current,null);assert.equal(s.history[0].provider,'local')
  await w.locator('.convo .mainLink').first().click()
  await w.locator('article').waitFor()
  await button('只读分析').click()
  await text('逐项确认').click()
  await send('调用 Write 工具新建 result.txt，内容为「你好」和刚读到的项目编号。')
  await button('允许一次').waitFor({timeout:155000})
  await screenshot('review')
  assert(!fs.existsSync(path.join(root,'result.txt')))
  // Leave a pending approval in chat A. B must wait for the same writable directory.
  await w.locator('.projectLink.active').getByRole('button',{name:'在项目中新建对话'}).click()
  await send('先查看项目目录')
  await w.getByText(/已排队 · /).waitFor()
  let two=(await rpc('init')).value
  assert.equal(two.pool.length,2)
  assert.equal(two.pending.length,0)
  await w.locator('nav button').filter({hasText:'任务队列'}).click()
  await screenshot('queue')
  await button('取消排队').click()
  await w.locator('.jobRow button').first().click()
  await button('允许一次').waitFor()
  await button('允许一次').click()
  s=await idle()
  assert.equal(s.current.session,session)
  assert.match(fs.readFileSync(path.join(root,'result.txt'),'utf8'),/5178/)
  await button('项目文件与改动').click()
  await button('改动 1').click()
  await screenshot('result')
  await button('收起项目面板').click()
  console.log('Restore, consent, write and change display OK')
  await send('调用 Write 工具新建 stop.txt，写入你好。')
  await button('允许一次').waitFor({timeout:155000})
  await button('停止任务').click()
  await text('已停止任务').waitFor({timeout:20000})
  assert(!fs.existsSync(path.join(root,'stop.txt')))
  console.log('Stop pending change OK')
}
