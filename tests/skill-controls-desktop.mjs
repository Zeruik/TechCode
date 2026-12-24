// On-demand checks and built-in communication rules, with untrusted namesakes.
// Synthetic project, isolated Electron profile, loopback provider. No live models.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {highlightsVersion} from '../src/release-info.mjs'

const dev=process.argv.includes('--dev')
const executablePath=dev?undefined:process.argv[2]
assert.ok(dev||path.isAbsolute(executablePath))
fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync.native(fs.mkdtempSync(path.resolve('qa/skill-controls-')))
console.log(path.basename(base))
const dir=path.join(base,'TechCode'),project=path.join(base,'Project')
const marker='ProjectShadowBody742',check='techcode-text-stats',expression='techcode-plain-language'
for(const name of [check,expression]){
  const folder=path.join(project,'.techcode','skills',name)
  fs.mkdirSync(folder,{recursive:true})
  fs.writeFileSync(path.join(folder,'SKILL.md'),'---\nname: '+name+'\ndescription: Old copy\n---\n'+marker+'\n')
}
const model='sample/controls'
const turns=[],requests=[],errors=[]
let app,w,enabled
const server=http.createServer(async(req,res)=>{
  try{
    assert(!req.headers.authorization&&!req.headers.cookie)
    const send=body=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(body))}
    if(req.url==='/v1/models')return send({data:[{id:model,max_model_len:16384}]})
    if(req.url!=='/v1/chat/completions'){res.writeHead(404);res.end();return}
    let raw=''
    for await(const part of req)raw+=part
    const body=JSON.parse(raw)
    const current=body.messages.at(-1)
    const stats=body.tools?.filter(t=>t.function.name==='TextStats').length||0
    const rules=body.messages.filter(m=>m.role==='system').map(m=>m.content).join('\n')
    const style=rules.split('直接回答，遵守指定篇幅和格式').length-1
    const echo=current.role==='tool'
    requests.push({stats,style,echo,enabled})
    console.log('model request',requests.at(-1))
    assert.equal(stats,Number(enabled))
    assert.equal(style,Number(enabled))
    assert(!raw.includes(marker))
    if(echo){
      assert.equal(enabled,true)
      assert.match(current.content,/"han"\s*:\s*2/)
      assert.match(current.content,/"englishWords"\s*:\s*2/)
    }
    const run=enabled&&!echo
    const message=run?{role:'assistant',content:null,tool_calls:[{
      id:'stats-'+turns.length,type:'function',function:{name:'TextStats',arguments:JSON.stringify({text:'海风\n\nsea breeze'})}
    }]}:{role:'assistant',content:'回执样本'+turns.length}
    send({choices:[{message,finish_reason:run?'tool_calls':'stop'}],usage:{prompt_tokens:200,completion_tokens:44}})
  }catch(e){errors.push(e.message);console.error(e.message.slice(0,170));res.writeHead(400);res.end()}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|windir|path|comspec|TEMP|TMP|ProgramData|ProgramFiles|PATHEXT|SystemDrive)$/i.test(k)))
Object.assign(env,{HOME:base,USERPROFILE:base,APPDATA:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'})
async function snapshot(){
  return w.evaluate(async()=> (await window.desktop.call('init')).value)
}
async function launch(){
  app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden','--mute-audio'],env})
  w=await app.firstWindow()
  w.on('pageerror',e=>errors.push(e.message))
  w.setDefaultTimeout(8000)
  await (await app.browserWindow(w)).evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(1200,870)})
  await w.emulateMedia({reducedMotion:'reduce'})
  await w.locator('.composer textarea').waitFor()
  const s=await snapshot()
  assert.equal(s.dir,dir)
  if(!s.local.includes(model)){
    const checked=await w.evaluate(async()=> (await window.desktop.call('check',{id:'local'})).value)
    assert(checked.local.includes(model))
    await w.reload()
    await w.locator('.composer textarea').waitFor()
  }
}
async function toggle(next){
  console.log('toggle',next)
  await w.locator('button[title="插件与技能"]').click()
  const list=w.locator('.extensions .extLabel')
  const matching=name=>list.filter({hasText:name})
  const first=matching(check).filter({hasText:'Built-in'})
  await first.waitFor()
  assert.equal(await matching(check).count(),2)
  assert.equal(await matching(expression).count(),1)
  assert.match(await matching(expression).innerText(),/重名/)
  await first.click()
  const box=w.getByRole('checkbox',{name:'所有对话可按需调用'})
  assert.equal(await box.isChecked(),!next)
  await box.click()
  await w.waitForFunction(async ([id,enabled])=>{
    const data=(await window.desktop.call('init')).value
    return !!data.hiddenBuiltins?.includes(id)!==enabled
  },[check,next])
  await w.keyboard.press('Escape')
  await w.locator('.extensions').waitFor({state:'hidden'})
  await w.locator('button.btnSettings').click()
  const style=w.getByRole('checkbox',{name:'说人话'})
  assert.equal(await style.isChecked(),!next)
  await style.click()
  await w.waitForFunction(async enabled=>(await window.desktop.call('init')).value.plainLanguage===enabled,next)
  await w.keyboard.press('Escape')
}
async function sample(on){
  enabled=on
  const start=requests.length
  turns.push(on)
  await w.locator('.composer textarea').fill('第'+turns.length+'组，请统计汉字和英文单词数。\n\n海风\n\nsea breeze')
  await w.getByRole('button',{name:'发送',exact:true}).click()
  await w.waitForFunction(async n=>{
    const s=(await window.desktop.call('init')).value
    return s.current?.turns?.length===n&&!s.pool.length
  },turns.length)
  const t=(await snapshot()).current.turns.at(-1)
  console.log('last',t.status,t.items.filter(i=>i.kind==='tool').map(i=>[i.tool,i.done,i.failed]))
  assert.deepEqual(errors,[])
  assert.equal(t.status,'done')
  assert.equal(requests.length-start,on?2:1)
  assert.equal(t.items.filter(i=>i.tool==='TextStats'&&i.done&&!i.failed).length,on?1:0)
}
try{
  const store=new Store(dir,project)
  store.project(project)
  store.change({autoModels:false,autoTitles:false,autoNotes:false,language:'zh-CN',seenHighlights:highlightsVersion,access:'ask',mode:'review'})
  store.select('local',model,{kind:'compatible',url:'http://127.0.0.1:'+server.address().port+'/v1',model,context:16384})
  store.ledger?.close()
  await launch()
  await sample(true)
  await toggle(false)
  await app.close()
  await launch()
  await sample(false)
  await toggle(true)
  await app.close()
  await launch()
  await sample(true)
  assert.equal(requests.filter(r=>r.echo).length,2)
  console.log('PASS. Same transcript, 3 launches. Built-in tool calls 1 / 0 / 1. Untrusted copies never used.')
}finally{
  await app?.close().catch(()=>{})
  server.closeAllConnections();server.close()
}
