import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {scope} from '../src/companion-state.mjs'

// A throwaway profile. No installer, real model key or signed release is needed.
fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/review-'))
const data=path.join(base,'TechCode'),project=path.join(base,'project'),plugin=path.join(base,'plugin')
const skill=path.join(plugin,'skills','fixture','SKILL.md')
const header='---\nname: QA审阅示例\n---\n'
for(const p of [project,path.join(plugin,'.techcode-plugin'),path.dirname(skill)])fs.mkdirSync(p,{recursive:true})
fs.writeFileSync(skill,header+'summarize code')
fs.writeFileSync(path.join(plugin,'.techcode-plugin','plugin.json'),JSON.stringify({name:'QA审阅插件',mcpServers:{
  example:{url:'http://127.0.0.1:65532/path-for-local-use-only'}
}}))
const store=new Store(data,project)
store.project(project)
store.change({autoModels:false,autoTitles:false})
const setup=process.argv.includes('--bundle')?path.resolve('out/TechCode/TechCode.exe'):
  process.argv.includes('--install')?(process.env.TECHCODE_EXE||path.resolve('../TechCode.exe')):null
const e=await _electron.launch({executablePath:setup||undefined,
  args:[...(setup?[]:[path.resolve('build/app')]),'--start-hidden'],
  env:{...process.env,USERPROFILE:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
const errors=[]
try{
  const w=await e.firstWindow()
  w.setDefaultTimeout(12000)
  w.on('pageerror',err=>errors.push(err.message))
  const raw=(op,p)=>w.evaluate(([op,p])=>window.desktop.call(op,p),[op,p])
  const rpc=async(op,p)=>{const r=await raw(op,p);assert(!r.error,r.error);return r.value}
  const button=name=>w.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  await e.evaluate(({BrowserWindow,net,dialog},dir)=>{
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false)
    globalThis.answer='INJECTION'
    globalThis.requests=[]
    dialog.showOpenDialog=async()=>({filePaths:[dir],canceled:false})
    dialog.showMessageBox=async()=>({response:0})
    net.request=()=>{throw Error('Network disabled by test')}
    net.fetch=async(url,o)=>{
      if(url!=='https://api.openai.com/v1/responses')throw Error('Unexpected request')
      requests.push(o.body)
      if(globalThis.pauseReview)await globalThis.pauseReview
      const output=[{type:'message',content:[{type:'output_text',text:answer}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:43,output_tokens:1}}})+'\n\n')
    }
  },plugin)
  await w.emulateMedia({reducedMotion:'reduce'})
  await w.locator('.engine .on').waitFor()
  assert.equal((await rpc('init')).dir,data)
  await rpc('save',{id:'openai',key:'sk-'+'a'.repeat(36),model:'gpt-6.2-sol',use:true,remember:false})
  await w.reload()
  await w.locator('.engine .on').waitFor()

  // The real update verifier is covered in update.test.mjs. Inject only
  // renderer events, never bypass verification or allow a process launch.
  const version='99.0.0'
  const update=more=>e.evaluate(({BrowserWindow},u)=>{
    BrowserWindow.getAllWindows().find(win=>win.webContents.getURL().includes('/index.html')).webContents.send('change',{type:'updater',update:u})
  },{auto:true,available:true,v:version,...more})
  const input=w.getByLabel('输入任务')
  await input.fill('保留草稿')
  await update()
  await w.locator('.sidefoot .liveWeb').waitFor()
  assert(!await w.getByRole('dialog').count())
  await input.fill('')
  const modal=w.getByRole('dialog')
  await modal.waitFor()
  assert((await modal.innerText()).includes(version))
  await update({busy:true,progress:64})
  await modal.getByText(/64%/).first().waitFor()
  await update({ready:true})
  await modal.getByRole('button',{name:'安装已验证的更新'}).click()
  await modal.getByRole('heading',{name:'退出、安装并重新打开'}).waitFor()
  await modal.getByRole('button',{name:'退出并安装'}).waitFor()
  assert.match((await raw('updateInstall')).error,/已安装/)
  await click('关闭')
  await update()
  await click('帮助与版权')
  assert((await modal.innerText()).includes(version))
  await click('使用指南')
  const find=modal.getByLabel('搜索指南')
  await find.fill('回滚')
  await modal.getByRole('heading',{name:'恢复旧版本'}).waitFor()
  await find.fill('代码修复')
  await modal.getByRole('heading',{name:'代码修复'}).waitFor()
  assert(await modal.locator('.guideLinks').getByRole('button',{name:'快速修复'}).isVisible())
  await find.fill('CtrlShiftP')
  await modal.getByText('命令面板',{exact:true}).waitFor()
  await find.fill('长期记忆')
  await modal.locator('.guideLinks').getByRole('button',{name:'记忆与上下文'}).click()
  await modal.getByRole('heading',{name:'长期记忆'}).waitFor()
  console.log('Help searched rollback and shortcuts, then opened memory settings')
  await click('关闭')
  await update({available:false})
  console.log('Update UI deferred to preserve draft, displayed progress, offered install and deferred once per version')

  await click('插件与技能')
  await w.getByLabel('引用或添加目录前自动审核').click()
  await modal.locator('input:checked').waitFor()
  assert((await rpc('init')).autoExtReview)
  await click('审核并接入本地插件')
  await w.getByText(/未关联目录/).first().waitFor()
  assert(!(await rpc('init')).extraRoots.includes(plugin))
  await e.evaluate(()=>{globalThis.answer='CLEAR'})
  await click('审核并接入本地插件')
  await button('重新审核 QA审阅示例').waitFor()
  assert((await rpc('init')).extraRoots.includes(plugin))
  await click('引用 QA审阅示例')
  await click('已选 1 项 · 完成')
  const entry=async()=> (await rpc('scan')).find(r=>r.file===skill)
  const before=await entry()
  fs.writeFileSync(skill,header+'revised')
  const after=await entry()
  const send=async id=>raw('send',{...scope(await rpc('init')),prompt:'fixture',files:[],extensions:[id]})
  assert.match((await send(before.id)).error,/变化/)
  assert.match((await send(after.id)).error,/审核/)
  await click('插件与技能')
  await click('清空选择')
  await click('引用 QA审阅示例')
  await button('已选 1 项 · 完成').waitFor()
  assert((await entry()).reviewed)
  await click('重新审核 QA审阅示例')
  await w.getByText(/审核范围内未发现/).first().waitFor()
  const calls=await e.evaluate(()=>globalThis.requests)
  assert.equal(calls.length,4)
  for(const b of calls){
    const v=JSON.parse(b)
    assert(!b.includes('path-for-local-use-only')&&!v.tools?.length&&v.model==='gpt-6.2-sol')
  }
  console.log('AI review blocked risk, linked a local plugin, invalidated changed skills and omitted MCP configuration')
  // Suspend a synthetic provider response. Changing selection or closing the
  // gallery must neither block the renderer nor re-pin a canceled selection.
  await button('重新审核 QA审阅示例').waitFor()
  await e.evaluate(()=>{globalThis.pauseReview=new Promise(r=>globalThis.unpause=r)})
  await click('重新审核 QA审阅示例')
  await button('取消审核 QA审阅示例').waitFor()
  await click('取消引用 QA审阅示例')
  await click('完成')
  await e.evaluate(()=>{globalThis.unpause();delete globalThis.pauseReview})
  await click('插件与技能')
  await button('引用 QA审阅示例').waitFor()
  await button('重新审核 QA审阅示例').waitFor()
  const detail=w.locator('.extLabel').filter({hasText:'QA审阅示例'})
  await detail.click()
  const enabled=w.getByLabel('所有对话可按需调用'),trust=w.getByLabel('跳过 AI 审核',{exact:true})
  assert(!(await enabled.isChecked()))
  await enabled.click()
  await w.waitForFunction(()=>document.querySelector('.skillControls input')?.checked)
  await trust.click()
  await w.waitForFunction(async id=>{const r=await window.desktop.call('scan');const x=r.value?.find(e=>e.id===id);return x?.enabled&&x?.trusted},after.id)
  await e.evaluate(()=>{globalThis.answer='Read the project overview. Explain its main idea.'})
  await click('请 AI 起草低风险副本')
  const draft=modal.locator('.skillControls textarea')
  await draft.waitFor()
  await draft.fill('Summarize the provided public overview in two sentences.')
  await modal.getByPlaceholder('技能名称').fill('safe-review-demo')
  await modal.getByPlaceholder('描述').fill('Summarize a public overview')
  await click('保存副本')
  await w.waitForFunction(async()=>{const x=(await window.desktop.call('scan')).value?.find(e=>e.name==='safe-review-demo');return !!x&&!x.enabled&&!x.trusted})
  assert.equal(fs.readFileSync(skill,'utf8'),header+'revised')
  fs.writeFileSync(skill,header+'another revision')
  const changed=await entry()
  assert(!changed.enabled&&!changed.trusted&&!changed.reviewed)
  console.log('Background review allowed deselection and closing; editable copy left original untouched; changed content invalidated personal activation and trust')
  assert.deepEqual(errors,[])
}finally{
  await e.close()
  fs.rmSync(base,{recursive:true,force:true,maxRetries:5,retryDelay:500})
}
