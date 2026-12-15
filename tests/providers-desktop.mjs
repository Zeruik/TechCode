// Synthetic accounts, isolated data directory and intercepted public endpoints.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'
import {scope} from '../src/companion-state.mjs'
import {teamFor} from '../src/team.mjs'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import assert from 'node:assert/strict'
fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync(fs.mkdtempSync('qa/providers-')),project=path.join(base,'Project')
fs.mkdirSync(project)
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false,memories:{[project]:'parent-only-memo'}})
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
const w=await app.firstWindow(),errors=[]
w.on('pageerror',e=>errors.push(e.message))
w.setDefaultTimeout(12000)
await (await app.browserWindow(w)).evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(990,700)})
await w.emulateMedia({reducedMotion:'reduce'})
const rpc=async(op,a)=>{
  const r=await w.evaluate(([op,a])=>window.desktop.call(op,a),[op,a])
  if(r.error)throw Error(r.error)
  return r.value
}
const relay='https://relay.example/v1',key='fixture-'+ 'A'.repeat(28)
const localCalls=[]
const blob=path.join(base,'sha256-'+'a'.repeat(64)),details={format:'gguf'}
fs.writeFileSync(blob,'GGUF')
const server=http.createServer(async(req,res)=>{
  let data=''
  for await(const c of req)data+=c
  if(req.url==='/api/tags')res.end(JSON.stringify({models:[{model:'tiny:mock',details,size:2500000}]}))
  else if(req.url==='/api/show')res.end(JSON.stringify({details,modelfile:'FROM '+blob,capabilities:['tools','thinking']}))
  else if(req.url==='/api/chat'){
    localCalls.push({headers:req.headers,body:JSON.parse(data)})
    res.end(JSON.stringify({done:true,message:{content:'OK'},eval_count:3,prompt_eval_count:30})+'\n')
  }else{res.writeHead(404);res.end()}
})
async function run(){
  await rpc('send',{...scope(await rpc('init')),prompt:'/分工 test',files:[],extensions:[]})
  for(let i=0;i<100;i++){
    const s=await rpc('init')
    if(!s.pool.length){
      const t=s.current.turns.at(-1)
      assert.equal(t.status,'done',t.error)
      assert.equal(t.workers.length,2)
      return t
    }
    await w.waitForTimeout(100)
  }
  throw Error('Timed out waiting for team')
}
try{
  await w.locator('.engine .on').waitFor()
  await app.evaluate(({net},key)=>{
    const hits=globalThis.hits=[]
    net.fetch=async(url,o)=>{
      if(o.credentials!=='omit'||o.redirect!=='error')throw Error()
      if(url==='https://relay.example/v1/models'&&o.headers.Authorization==='Bearer '+key)return Response.json({data:[{id:'demo'}]})
      if(url==='https://api.openai.com/v1/responses'){
        if(new Headers(o.headers).get('authorization')!=='Bearer '+'sk-'+'Y'.repeat(44))throw Error()
        const first=!hits.length,summary=o.body.includes('请先汇总以上子 Agent')
        const output=first?[{type:'function_call',name:'Delegate',call_id:'call_1',arguments:JSON.stringify({tasks:[{name:'One',task:'solve'},{name:'Two',task:'review'}]})}]:
          [{type:'message',content:[{type:'output_text',text:summary?'两份执行回执均为 OK，本轮没有文件改动。':'Complete'}]}]
        hits.push(summary?'handoff':'lead')
        return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:20,output_tokens:10}}})+'\n\n')
      }
      if(url==='https://api.moonshot.cn/v1/chat/completions'){
        if(o.headers.Authorization!=='Bearer '+key+'K'||o.body.includes('parent-only-memo')||JSON.parse(o.body).reasoning_effort!=='high')throw Error()
        hits.push('child')
        return Response.json({choices:[{message:{content:'OK'},finish_reason:'stop'}],usage:{prompt_tokens:8,completion_tokens:2}})
      }
      throw Error()
    }
  },key)
  await rpc('save',{id:'relay',model:'demo',key,remember:false,relay,use:true})
  await rpc('check',{id:'relay'})
  await w.reload()
  await w.locator('button[title="'+relay+'"]').click()
  assert.equal(await w.locator('.providerTab').count(),10)
  await w.locator('#relayURL').waitFor()
  assert.equal(await w.locator('#key').inputValue(),'')
  assert(await w.locator('.connections .actionrow').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
  await capture(app,w,'providers-small')
  await w.locator('#relayURL').fill('https://other.example/v1')
  assert(await w.locator('.connections .actionrow .primary').isDisabled())
  await w.keyboard.press('Escape')
  await rpc('save',{id:'kimi',model:'kimi-k3.1-pro',key:key+'K',remember:false,use:false})
  await rpc('save',{id:'openai',model:'gpt-6.2-astra',key:'sk-'+'Y'.repeat(44),remember:false,use:true})
  await w.reload()
  await w.locator('.control[title="Agent 协作"]').click()
  await w.getByLabel('子 Agent 平台').selectOption('kimi')
  await w.getByRole('button',{name:'保存协作设置'}).click()
  await w.getByText('协作设置已保存').waitFor()
  assert.equal(teamFor(await rpc('init')).provider,'kimi')
  await w.keyboard.press('Escape')
  const t=await run()
  assert.deepEqual(await app.evaluate(()=>globalThis.hits),['lead','child','child','lead','handoff'])
  assert(t.items.some(i=>i.kind==='text'&&i.content.includes('两份执行回执')))
  assert(t.workers.every(w=>w.provider==='kimi'&&w.status==='done'))
  assert.equal(new Set([t.lead.avatar,...t.workers.map(w=>w.avatar)]).size,3)
  assert(!JSON.stringify(t).includes(key))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  await rpc('localSelect',{model:'tiny:mock',service:{kind:'ollama',url:'http://127.0.0.1:'+server.address().port,tune:true,layers:3}})
  await rpc('select',{id:'openai',model:'gpt-6.2-astra'})
  await app.evaluate(()=>globalThis.hits.length=0)
  await w.reload()
  await w.locator('.control[title="Agent 协作"]').click()
  await w.getByLabel('子 Agent 平台').selectOption('local')
  assert.equal(await w.getByLabel('子 Agent 思考').inputValue(),'enabled')
  assert.equal(await w.getByLabel('子 Agent 思考').locator('option').count(),1)
  await w.getByRole('button',{name:'保存协作设置'}).click()
  await w.getByText('协作设置已保存').waitFor()
  assert.equal(teamFor(await rpc('init')).provider,'local')
  await w.keyboard.press('Escape')
  const task=await run()
  assert.deepEqual(await app.evaluate(()=>globalThis.hits),['lead','lead','handoff'])
  assert(task.items.some(i=>i.kind==='text'&&i.content.includes('两份执行回执')))
  assert(task.workers.every(w=>w.provider==='local'&&w.status==='done'))
  assert.equal(localCalls.length,2)
  for(const {headers,body} of localCalls){
    assert.equal(headers.authorization,undefined)
    assert.equal(body.think,true)
    assert.equal(body.options.num_gpu,3)
    assert(body.options.num_batch>0)
  }
  assert.deepEqual(errors,[])
  console.log('Relay controls, credential isolation, cloud and local cross-provider rounds passed')
}finally{server.close();await app.close()}
