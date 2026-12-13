import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Store} from '../src/store.mjs'
import {Scheduler} from '../src/jobs.mjs'
import {teamKey,teamFor} from '../src/team.mjs'

test('old chat settings cannot restore an obsolete global worker limit',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'team-limit-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const data=path.join(root,'data')
  const store=new Store(data,root)
  store.select('openai','gpt-6.2-astra')
  const key=teamKey(store.prefs)
  store.change({teams:{[key]:{enabled:false,model:'gpt-6.2-astra',limit:2}}})
  const chat=store.begin('Old chat',[])
  store.change({agentLimit:5})
  store.open(chat.id)
  assert.equal(teamFor(store.prefs).limit,5)
  store.select('deepseek','deepseek-v4-flash')
  assert.equal(teamFor(store.prefs).limit,5)
  assert.equal(teamFor(new Store(data,root).prefs).limit,5)
})

test('worker capacity is shared and changes while jobs await admission',async()=>{
  const store={prefs:{agentLimit:1,parallel:50}}
  const scheduler=new Scheduler(store,()=>{})
  const signal=new AbortController().signal
  const first=await scheduler.workerSlots.acquire(signal)
  let admitted=false
  const second=scheduler.workerSlots.acquire(signal).then(release=>{admitted=true;return release})
  await Promise.resolve()
  assert.equal(admitted,false)
  store.prefs.agentLimit=2
  scheduler.workerSlots.drain()
  const releaseSecond=await second
  assert.equal(scheduler.workerSlots.used,2)
  store.prefs.agentLimit=1
  first()
  assert.equal(scheduler.workerSlots.used,1)
  releaseSecond()
  assert.equal(scheduler.workerSlots.used,0)
})

import {requestedBrowserUrl,browserUrl} from '../src/browser.search.mjs'
test('browser navigation binds only one user-supplied URL and still checks it',()=>{
  const url='https://example.com/station'
  assert.equal(requestedBrowserUrl(undefined,'访问 '+url+'，查阅编号。'),url)
  assert.equal(requestedBrowserUrl(url,'无链接'),url)
  assert.throws(()=>requestedBrowserUrl('',url+' '+url+'/other'))
  assert.throws(()=>requestedBrowserUrl(undefined,'无链接'))
  assert.throws(()=>browserUrl(requestedBrowserUrl(null,'https://example.com/?password=example')))
})

import {attachmentBlocks} from '../src/attachments.mjs'
test('explicit single PDF page excludes adjacent pages and keeps whole-file requests intact',()=>{
  const pdf=[{name:'station.pdf',pdfHash:'b'.repeat(64),pdfScope:'2',text:'[PDF 1 / 3]\nFIRST\n[PDF 2 / 3]\nTARGET\n[PDF 3 / 3]\nLAST'}]
  const focus=attachmentBlocks(pdf,'只读第 2 页')[0].text
  assert.match(focus,/TARGET/)
  assert.doesNotMatch(focus,/FIRST|LAST/)
  assert.doesNotMatch(attachmentBlocks(pdf,'总结全文')[0].text,/FIRST|LAST/)
  assert.match(attachmentBlocks([{...pdf[0],pdfScope:'all'}],'总结全文')[0].text,/FIRST[\s\S]*LAST/)
  assert.throws(()=>attachmentBlocks([{...pdf[0],pdfScope:'4'}],'只读第 4 页'),/超出/)
  assert.throws(()=>attachmentBlocks([{...pdf[0],pdfScope:undefined}],'总结全文'),/选择页码/)
})
