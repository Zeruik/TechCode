// Isolated projects with identical filenames. Inspect the request body, not a model's claimed cwd.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'
import {scope} from '../src/companion-state.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync(fs.mkdtempSync('qa/ide-ui-'))
const a=path.join(base,'Project'),b=path.join(base,'Atlas')
for(const root of [a,b]){
  fs.mkdirSync(root)
  fs.writeFileSync(path.join(root,'main.ts'),'export const value = "'+path.basename(root)+'"')
}
const automatic=!process.argv.includes('--no-autonotes')
new Store(path.join(base,'TechCode'),a).change({autoModels:false,autoTitles:false,autoNotes:automatic,
  memories:{[a]:'memo-alpha',[b]:'memo-beta'},projectTitles:{[a]:{source:'manual',title:'示例项目'}}})
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
const w=await app.firstWindow(),errors=[]
w.on('pageerror',e=>errors.push(e.message))
w.setDefaultTimeout(15000)
await (await app.browserWindow(w)).evaluate(x=>x.webContents.setBackgroundThrottling(false))
await w.emulateMedia({reducedMotion:'reduce'})
const rpc=async(op,a)=>{
  const r=await w.evaluate(([op,a])=>window.desktop.call(op,a),[op,a])
  if(r.error)throw Error(r.error)
  return r.value
}
async function wait(test){
  const end=Date.now()+15000
  do{
    const s=await rpc('init')
    if(test(s))return s
    await w.waitForTimeout(40)
  }while(Date.now()<end)
  throw Error('Timeout '+test)
}
const click=name=>w.getByRole('button',{name,exact:true}).click()
const open=async folder=>{
  await app.evaluate((_,v)=>{globalThis.mock.folder=v},folder)
  await click('打开文件夹')
  return wait(s=>s.project===folder)
}
const send=async(prompt,queue=['完成'])=>{
  await app.evaluate((_,q)=>{globalThis.mock.queue=q},queue)
  await w.getByLabel('输入任务').fill(prompt)
  await click('发送')
  return wait(s=>s.current?.turns.at(-1)?.prompt===prompt&&s.current.turns.at(-1).status==='done'&&!s.pool.length)
}
const last=()=>app.evaluate(()=>globalThis.mock.requests.at(-1))
try{
  await w.locator('.engine .on').waitFor()
  await app.evaluate(({net,dialog})=>{
    const f=globalThis.mock={requests:[]}
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[f.folder]})
    net.fetch=async(url,opts)=>{
      if(url==='https://api.openai.com/v1/models')return Response.json({data:[{id:'gpt-6.2-astra'}]})
      if(url!=='https://api.openai.com/v1/responses')throw Error()
      f.requests.push(JSON.parse(opts.body))
      const reply=f.queue.shift()
      if(!reply)throw Error()
      const output=Array.isArray(reply)?[{type:'function_call',name:reply[0],arguments:JSON.stringify(reply[1]),call_id:crypto.randomUUID()}]:
        [{type:'message',content:[{type:'output_text',text:reply}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:10,output_tokens:5}}})+'\n\n')
    }
  })
  await rpc('save',{id:'openai',key:'sk-'+'A'.repeat(40),model:'gpt-6.2-astra',use:true,remember:false})
  await rpc('check',{id:'openai'})
  await w.reload()
  const old=await send('第一份报告')
  await click('代码模式')
  assert.equal((await rpc('init')).chat,old.chat)
  await w.locator('.codeTree button').filter({hasText:'main.ts'}).click()
  await w.locator('.view-lines').waitFor()
  await w.evaluate(()=>window.techEditor.editor.getEditors()[0].getModel().setValue('// unsent buffer'))
  const s=await send('我在编辑哪份文件？',[['Write',{file_path:'main.ts',content:'oops'}],'当前文件有未保存的修改。'])
  const body=JSON.stringify(await last())
  assert.match(body,/main.ts/)
  assert.match(body,/示例项目/)
  assert.match(body,/memo-alpha/)
  assert.doesNotMatch(body,/unsent buffer|export const value|memo-beta/)
  const t=s.current.turns.at(-1)
  assert.equal(t.editor.dirty,true)
  assert(t.items.some(i=>i.tool==='Write'&&i.failed))
  assert.equal(s.chat,old.chat)
  await click('在工作目录中新建对话')
  const fresh=await wait(v=>v.chat===null)
  assert.equal(fresh.project,a)
  assert.equal(fresh.access,'auto')
  await click('附带当前文件路径')
  await send('新任务')
  // A new thread may see a shared summary from the same project only.
  const request=JSON.stringify(await last())
  assert.doesNotMatch(request,/main\.ts|unsent buffer|export const value|我在编辑哪份文件|当前文件有未保存的修改|memo-beta/)
  const shared=/项目记忆及历史任务摘要[^\\]{0,90}\\nmemo-alpha\\n任务：第一份报告/
  if(automatic)assert.match(request,shared)
  assert.doesNotMatch(automatic?request.replace(shared,''):request,/第一份报告/)
  await click('附带当前文件路径')
  const second=await open(b)
  assert.equal(second.chat,null)
  await w.locator('.codeTree button').filter({hasText:'main.ts'}).click()
  await w.locator('.view-lines').waitFor()
  await assert.rejects(rpc('send',{...scope(s),files:[],prompt:'stale'}))
  await assert.rejects(rpc('send',{...scope(second),files:[],prompt:'stale',editor:t.editor}))
  const current=await send('第二份报告',[['Read',{file_path:'main.ts'}],'Atlas 已读取。'])
  const read=JSON.stringify(await last())
  assert.match(read,/export const value/)
  assert.match(read,/Atlas/)
  assert.match(read,/memo-beta/)
  assert.doesNotMatch(read,/memo-alpha|unsent buffer|第一份报告|示例项目/)
  assert.equal((await open(b)).chat,current.chat)
  await click('工作目录中的对话')
  assert.doesNotMatch(await w.locator('.searchResults').innerText(),/第一份报告/)
  await w.getByRole('dialog',{name:'工作目录中的对话'}).getByRole('button',{name:'关闭',exact:true}).click()
  await open(a)
  await click('工作目录中的对话')
  await w.locator('.searchResults button').filter({hasText:'第一份报告'}).click()
  await wait(v=>v.chat===old.chat)
  assert.match(await w.locator('.shareTab').innerText(),/未保存/)
  assert.match(await w.locator('.view-lines').innerText(),/unsent/)
  assert.match(await w.locator('.tabSnapshot').innerText(),/main.ts/)
  await capture(app,w,'editor-context')
  const win=await app.browserWindow(w)
  await win.evaluate(x=>x.setContentSize(800,580))
  await w.waitForFunction(()=>document.documentElement.clientWidth<900)
  assert(await w.evaluate(()=>['.ideBinding','.ideCrumb','.shareTab','.composer .send'].every(selector=>{
    const el=document.querySelector(selector),r=el.getBoundingClientRect()
    return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&el.clientWidth+2>=el.scrollWidth
  })))
  await capture(app,w,'editor-context-small')
  await click('保存文件')
  await click('对话模式')
  const main=await send('普通聊天')
  assert.equal(main.chat,old.chat)
  assert.equal(main.current.turns.at(-1).editor,undefined)
  assert.deepEqual(errors,[])
  console.log('Workspace-bound chat, tab metadata, unsaved edits, stale sends, project memory and history isolation OK')
}finally{
  await rpc('editDirty',{count:0})
  await app.close()
}
