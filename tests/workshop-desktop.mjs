// node tests/workshop-desktop.mjs [--dev | --install]. Synthetic model and profile.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {SkillVersions} from '../src/skill-versions.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/workshop-')),project=path.join(base,'Project')
fs.mkdirSync(project)
const store=new Store(path.join(base,'TechCode'),project)
store.change({autoModels:false,autoTitles:false,theme:'dark'})
store.select('openai','gpt-6.2-astra')
const chat=store.begin('请核对报告中的标题。\n'+path.join(project,'omit-private.md'),[])
const task=chat.turns[0]
task.status='done'
task.items=[{kind:'text',content:'已核对标题和编号。\ncontact@example.org'}]
store.save(chat)
const first={name:'verify-draft',description:'审阅报告',body:'核对各节标题和编号。'}
const second={...first,body:first.body+'\n'+Array(55).fill('检查标题是否遗漏，核对顺序。').join('\n')}
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
try{
  const w=await app.firstWindow(),win=await app.browserWindow(w),errors=[]
  await win.evaluate(x=>x.webContents.setBackgroundThrottling(false))
  await w.emulateMedia({reducedMotion:'reduce'})
  w.setDefaultTimeout(10000)
  w.on('pageerror',err=>errors.push(err.message))
  await w.locator('.engine .on').waitFor()
  await app.evaluate(({net},drafts)=>{
    globalThis.sent=[]
    net.fetch=async(url,opts)=>{
      if(url.endsWith('/models'))return Response.json({data:[{id:'gpt-6.2-astra'}]})
      if(url!=='https://api.openai.com/v1/responses')throw Error('Unexpected request')
      globalThis.sent.push(opts.body)
      const output=[{type:'message',content:[{type:'output_text',text:JSON.stringify(drafts.shift())}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:20,output_tokens:8}}})+'\n\n')
    }
  },[first,second])
  const raw=(op,args)=>w.evaluate(([op,args])=>window.desktop.call(op,args),[op,args])
  const sent=()=>app.evaluate(()=>globalThis.sent)
  const button=name=>w.getByRole('button',{name,exact:true}).last()
  const click=name=>button(name).click()
  const learn=w.getByRole('dialog',{name:'验收与复用'})
  const versions=new SkillVersions(path.join(base,'Skills'),path.join(base,'TechCode'))
  const detail=()=>versions.detail(first.name)
  const waitDraft=body=>w.waitForFunction(body=>Array.from(document.querySelectorAll('textarea')).some(e=>e.value===body),body)
  const visible=async name=>{
    const btn=button(name)
    await btn.waitFor()
    assert(await btn.evaluate(b=>{
      const r=b.getBoundingClientRect()
      return [r.top+3,r.bottom-3].every(y=>b.contains(document.elementFromPoint(r.x+r.width/2,y)))
    }),name+' clipped')
  }
  const saved=await raw('save',{id:'openai',key:'sk-'+'A'.repeat(36),model:'gpt-6.2-astra',use:true,remember:false})
  assert(!saved.error,saved.error)
  await w.reload()
  const args={chat:chat.id,turn:task.id,...first}
  assert((await raw('learn',args)).error,'Unaccepted tasks cannot be saved')
  await click('验收与复用')
  await click('验收通过')
  await click('AI 提炼')
  await button('发送并生成草稿').waitFor()
  assert.equal((await sent()).length,0)
  await click('发送并生成草稿')
  await waitDraft(first.body)
  assert.equal(versions.list().length,0)
  assert.equal((await sent()).length,1)
  assert.doesNotMatch((await sent())[0],/omit-private|contact@example/)
  await click('保存技能')
  await learn.waitFor({state:'detached'})
  assert.equal(detail().version,1)
  const original=detail().digest

  await w.locator('.reviewTask').last().click()
  await w.getByLabel('目标技能').selectOption(first.name)
  await waitDraft(first.body)
  await w.getByLabel('改进意见').fill('补充检查标题是否遗漏。')
  await click('AI 提炼')
  await click('发送并生成草稿')
  await waitDraft(second.body)
  assert.equal(detail().version,1)
  assert.equal((await sent()).length,2)
  assert.match((await sent())[1],/标题是否遗漏/)
  await w.locator('.skillDiff .inserted').first().waitFor()
  await visible('保存新版本')
  await click('保存新版本')
  await learn.waitFor({state:'detached'})
  assert.equal(detail().version,2)
  assert((await raw('skillRestore',{name:first.name,base:original,version:1})).error)

  await click('插件与技能')
  await click('技能工坊')
  await w.getByLabel('搜索本机技能').fill('不存在')
  await w.getByText('没有匹配的技能').waitFor()
  await w.getByLabel('搜索本机技能').fill('审阅')
  await click('版本记录')
  await w.getByLabel('历史版本').selectOption('1')
  await w.locator('.skillDiff .deleted').first().waitFor()
  await win.evaluate(x=>x.setSize(795,596))
  await w.waitForTimeout(200)
  await visible('恢复为新版本')
  await click('恢复为新版本')
  await visible('确认恢复')
  await click('取消')
  assert.equal(detail().version,2)
  await click('恢复为新版本')
  await click('确认恢复')
  await w.locator('.workTitle').getByText('v3').waitFor()
  assert.equal(detail().body,first.body)
  assert.equal(detail().from,1)
  assert.equal(detail().versions.length,3)
  await w.keyboard.press('Escape')
  await w.locator('.composer textarea').fill('请审阅报告')
  await w.locator('.fileTags button').filter({hasText:first.name}).click()
  await w.locator('.extensions input').filter({visible:true}).first().waitFor()
  assert.equal((await sent()).length,2,'suggestions stay local')
  await w.keyboard.press('Escape')
  await w.keyboard.press('F1')
  await w.getByLabel('搜索指南').waitFor()
  await w.keyboard.press('Escape')
  assert.equal(await w.locator('.composer textarea').inputValue(),'请审阅报告')
  assert.deepEqual(errors,[])
  console.log('Skill consent, filtered AI drafts, review, version diff and rollback in small dark window OK')
}finally{await app.close()}
