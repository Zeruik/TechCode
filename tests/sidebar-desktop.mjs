// Isolated Electron profile, disposable chats and scripted model responses.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {scope} from '../src/companion-state.mjs'
import {capture} from './capture.mjs'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/sidebar-'))
const data=path.join(base,'TechCode'),a=path.join(base,'Atlas'),b=path.join(base,'Workspace')
for(const dir of [a,b])fs.mkdirSync(dir)
const store=new Store(data,a)
store.project(b)
store.select('local','test-model')
store.change({autoModels:false,autoTitles:false,freshAccess:'ask',access:'ask',theme:'light',railLabels:true})
fs.writeFileSync(path.join(data,'pet.json'),JSON.stringify({enabled:false}))
function fixture(title){
  store.project(a)
  const chat=store.begin(title,[])
  Object.assign(chat.turns[0],{status:'done',items:[{kind:'text',id:'done',content:'已完成'}]})
  store.save(chat)
  return chat
}
const old=fixture('检查组件'),recent=fixture('整理样式')
old.updated=recent.updated-10000;store.save(old)
const exe=process.argv.includes('--bundle')?path.resolve('out/TechCode/TechCode.exe'):undefined
const errors=[]
let e,w
const rpc=(p,op,arg)=>p.evaluate(([x,y])=>window.desktop.call(x,y),[op,arg])
const call=async(p,op,arg)=>{
  const r=await rpc(p,op,arg)
  assert(!r.error,op+' '+r.error)
  return r.value
}
const state=()=>call(w,'init')
const click=(p,name)=>p.getByRole('button',{name,exact:true}).last().click()
const row=c=>w.locator('.sidebar .mainLink').filter({hasText:c.title}).first()
async function init(p){
  p.setDefaultTimeout(9000)
  p.on('pageerror',err=>errors.push(err.message))
  await (await e.browserWindow(p)).evaluate(win=>win.webContents.setBackgroundThrottling(false))
  await p.emulateMedia({reducedMotion:'reduce'})
  return p
}
async function wait(ok){
  const end=Date.now()+15000
  for(;;){
    const s=await state()
    if(ok(s))return s
    if(Date.now()>end)throw Error('Timeout: '+ok+' '+JSON.stringify(s.current?.turns.at(-1)).slice(-500))
    await w.waitForTimeout(50)
  }
}
async function popup(trigger){
  const created=e.waitForEvent('window')
  await trigger()
  return init(await created)
}
async function manage(c,name){
  await row(c).click({button:'right'})
  await click(w,name)
}
try{
  e=await _electron.launch({executablePath:exe,args:[...(exe?[]:[path.resolve('build/app')]),'--start-hidden'],
    env:{...process.env,LOCALAPPDATA:base,USERPROFILE:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
  w=await init(await e.firstWindow())
  await e.evaluate(({net})=>{
    globalThis.writes=2
    net.fetch=async url=>{
      if(url.endsWith('/models'))return Response.json({data:[{id:'gpt-6.2-astra'}]})
      if(url!=='https://api.openai.com/v1/responses')throw Error('Test disallows network')
      const output=writes-->0?[{type:'function_call',call_id:crypto.randomUUID(),name:'Write',arguments:JSON.stringify({file_path:'blocked.txt',content:'x'})}]:
        [{type:'message',content:[{type:'output_text',text:'已检查。'}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:2,output_tokens:4}}})+'\n\n')
    }
  })
  await w.locator('.engine .on').waitFor({timeout:18000})
  assert.equal((await state()).dir,data)
  const frame=await e.browserWindow(w)
  const size=async(width,height)=>{
    await frame.evaluate((win,pair)=>win.setContentSize(...pair),[width,height])
    await w.waitForFunction(width=>Math.abs(innerWidth-width)<4,width)
  }
  const checkRecycle=async()=>{
    const measure=await w.locator('.rail button[title="TechCode 回收站"]').evaluate(el=>{
      const range=document.createRange()
      range.selectNodeContents([...el.childNodes].find(n=>n.nodeType===Node.TEXT_NODE))
      return {lines:range.getClientRects().length,overflow:el.scrollWidth-el.clientWidth}
    })
    assert.equal(measure.lines,1,'the full recycle label should stay on one line')
    assert(measure.overflow<=1,'the recycle label must not be clipped')
  }
  for(const width of [1010,846,780]){
    await size(width,575)
    await checkRecycle()
    const visible=await w.locator('.rail').evaluate(rail=>{
      const frame=rail.getBoundingClientRect()
      return [...rail.querySelectorAll('button')].every(el=>{
        const box=el.getBoundingClientRect()
        return box.width>0&&box.left>=frame.left-1&&box.right<=frame.right+1&&el.clientWidth+1>=el.scrollWidth
      })
    })
    assert(visible,'every labeled button must remain inside the rail at width '+width)
  }
  for(const sel of ['.sidefoot','.rail','.groups','.composer']){
    assert(await w.locator(sel).first().evaluate(el=>el.clientHeight>0&&el.clientWidth+1>=el.scrollWidth),sel)
  }
  await click(w,'隐藏导航名称')
  await w.locator('.sidebar.compact').waitFor()
  await click(w,'显示导航名称')
  await manage(old,'置顶项目')
  const nested=w.locator('.pinned .projectGroup .convo')
  await nested.nth(1).waitFor()
  assert.equal(await w.locator('.pinned > .convo').count(),0)
  assert((await rpc(w,'manage',{type:'pin',id:old.id})).error)
  await click(w,'已置顶')
  await nested.first().waitFor({state:'hidden'})
  await click(w,'已置顶')
  await size(1200,800)
  await checkRecycle()
  await nested.nth(1).waitFor()
  assert((await nested.first().innerText()).includes(recent.title))
  // Native window is hidden. Dispatch the HTML drag events in the content area.
  await nested.evaluateAll(([first,second])=>{
    const dataTransfer=new DataTransfer()
    for(const [node,type] of [[second,'dragstart'],[first,'dragover'],[first,'drop'],[second,'dragend']]){
      node.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer,clientY:node.getBoundingClientRect().top+1}))
    }
  })
  await wait(s=>s.sideManual)
  await w.reload()
  await nested.nth(1).waitFor()
  assert((await nested.first().innerText()).includes(old.title))
  await manage(old,'标记为未读')
  await nested.first().locator('.unreadDot').waitFor()
  await row(old).click()
  await nested.first().locator('.unreadDot').waitFor({state:'hidden'})
  await manage(old,'创建对话分支')
  const branch=(await wait(s=>s.current?.fork?.chat===old.id)).current
  await manage(branch,'归档')
  await wait(s=>s.archive.some(r=>r.id===branch.id))
  await click(w,'已归档')
  await click(w,'恢复对话')
  await wait(s=>s.chat===branch.id&&s.archive.length===0)
  await capture(e,w,'sidebar')
  console.log('Sidebar pin, fold, ordering, unread, fork and archive/restore passed.')

  const pet=await popup(()=>call(w,'pet',{enabled:true,preview:false}))
  await pet.locator('.cat').click({modifiers:['Shift']})
  await pet.locator('.petHeart').waitFor()
  assert.equal((await call(pet,'counts')).open,false)
  await click(pet,'收起工具栏')
  await pet.locator('.dock.folded').hover()
  await click(pet,'展开工具栏')
  await pet.locator('.dock.shown').waitFor()
  await call(w,'save',{id:'openai',model:'gpt-6.2-astra',use:true,key:'sk-'+'A'.repeat(40)})
  const start=async(project,prompt)=>{
    await call(w,'project',{path:project})
    await call(w,'send',{...scope(await state()),prompt,files:[]})
    return (await wait(s=>s.pool.some(j=>j.id===s.chat&&j.status==='approval'))).chat
  }
  const task1=await start(a,'分析图表'),task2=await start(b,'检查文字')
  const counts=await call(pet,'counts')
  assert.equal(counts.confirm,2)
  assert(counts.notices.every(n=>n.turn&&!n.title&&!n.text&&!n.project))
  assert((await rpc(pet,'notice',{id:task1,turn:'stale'})).error)
  assert((await rpc(w,'manage',{id:task1,type:'archive'})).error)
  await call(w,'pet',{preview:true})
  async function target(name){
    const title=pet.locator('.notice strong')
    if(await title.innerText()!==name)await click(pet,'下一项任务')
    await title.filter({hasText:name}).waitFor()
    await pet.locator('.notice').click()
  }
  await pet.locator('.notice strong').filter({hasText:/分析图表|检查文字/}).waitFor()
  const quick=await popup(()=>target('分析图表'))
  await quick.locator('.qFollow').waitFor()
  const first=(await call(quick,'brief')).scope
  assert.equal(first.chat,task1)
  assert.match(await pet.locator('.notice time').innerText(),/\d+:\d{2}/)
  assert((await rpc(quick,'approve',{})).error)
  const draft=quick.locator('textarea')
  await draft.fill('继续整理')
  await target('检查文字')
  await quick.locator('.qStatus').filter({hasText:'检查文字'}).waitFor()
  assert.equal(await draft.inputValue(),'')
  assert((await rpc(quick,'quickFollow',{scope:first,kind:'queue',prompt:'Wrong task'})).error)
  for(const theme of ['dark','system','light']){
    await call(w,'theme',{theme})
    for(const p of [pet,quick])await p.waitForFunction(v=>document.documentElement.dataset.theme===v,theme)
  }
  await call(w,'palette',{value:'gold'})
  for(const p of [pet,quick])await p.waitForFunction(()=>document.documentElement.dataset.palette==='gold')
  await capture(e,pet,'pet-tasks')
  await target('分析图表')
  await quick.locator('.qStatus').filter({hasText:'分析图表'}).waitFor()
  assert.equal(await draft.inputValue(),'继续整理')
  await click(quick,'排队')
  await wait(s=>s.current.followups?.length===1)
  await draft.fill('先别写文件')
  await click(quick,'插入')
  const end=await wait(s=>s.pool.length===1&&s.current.turns.length===2&&s.current.turns[1].status==='done')
  assert.equal(end.current.turns[1].prompt,'继续整理')
  assert.equal(end.pool[0].id,task2)
  assert.equal(end.pool[0].status,'approval')
  await call(w,'open',{id:task2})
  await click(quick,'停止任务')
  await wait(s=>s.pool.length===0)
  assert(![a,b].some(dir=>fs.existsSync(path.join(dir,'blocked.txt'))))
  assert.deepEqual(errors,[])
  console.log('Two concurrent tasks, private preview, scope, quick insert/queue, themes and dock passed.')
}finally{
  if(e)await e.close()
  fs.rmSync(base,{recursive:true,force:true,maxRetries:8,retryDelay:500})
}
