import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {once,EventEmitter} from 'node:events'
import {wordReviewPages} from '../src/word-review.mjs'
import {Jobs} from '../src/jobs.mjs'
import {grantKey,rememberGrant} from '../src/grants.mjs'
import {petRequest} from '../src/pet-request.mjs'
import {execute} from '../src/actions.mjs'

test('Word review paginates without truncating long lines or splitting Unicode pairs',()=>{
  const raw=('行 1\n'+'a'.repeat(13000)+'🐈\n').repeat(25)+'末尾\n\n'
  const pages=wordReviewPages(raw)
  assert(pages.length>20)
  assert.equal(pages.join(''),raw)
  assert(pages.every(s=>s.length<=12000&&s.isWellFormed()))
  const exact=wordReviewPages('abc🐈xyz',4)
  assert.deepEqual(exact,['abc','🐈xy','z'])
})

test('long Word approval cannot reuse grants or persist chapter contents in the turn log',async()=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'word-review-'))
  const out=path.join(project,'test.docx'),before=makeSet('before'),calls='write-word'
  function makeSet(name){return '# '+name+'\n'+'a'.repeat(20000)+'\n仅在审批期显示 '+name}
  const sections=['a','b'].map(n=>'techcode-drafts/run/'+n+'.md')
  fs.mkdirSync(path.join(project,'techcode-drafts','run'),{recursive:true})
  fs.writeFileSync(path.join(project,sections[0]),before)
  fs.writeFileSync(path.join(project,sections[1]),makeSet('second'))
  const t={id:'turn',model:'fixture',mode:'review',items:[]}
  const chat={id:'chat',provider:'openai',project,options:{mode:'review',model:'fixture'},turns:[t]}
  const snapshots=[],events=new EventEmitter(),store={save:c=>snapshots.push(JSON.stringify(c))}
  const job=new Jobs(store,e=>{if(e.pending.length)events.emit('approval',e.pending[0])})
  const wait=once(events,'approval')
  try{
    job.launch(chat,'',{},async({emit,ask,controller})=>{
      await execute({project,signal:controller.signal,mode:'review',enableWordSections:true,allowFull:()=>true,
        auto(){assert.fail('staged Word must not inherit full access')},
        announce:summary=>emit({type:'tool',callId:calls,tool:'CreateOffice',summary}),
        confirm:q=>ask({...q,tool:'CreateOffice',callId:calls},controller.signal)},
      {name:'CreateOffice',input:{file_path:'test.docx',sections}})
      emit({type:'toolResult',callId:calls,text:'已创建 test.docx'})
      return {session:'word-review'}
    })
    const [q]=await wait
    assert(q.patch.after.includes('仅在审批期显示 second'))
    assert(!q.rememberable)
    assert(!petRequest(q))
    assert.equal(grantKey(chat,t,q),null)
    assert(grantKey(chat,t,{...q,patch:{after:'普通文件',digest:'small'}}))
    assert.throws(()=>rememberGrant(store,chat,t,q,'full'),/无法记住/)
    assert(!fs.existsSync(out))
    job.pending.get(q.callId).answer(true)
    await job.done
    assert.equal(t.status,'done',t.error)
    assert(fs.existsSync(out))
    assert.deepEqual(t.items[0].patch,{wordSectionsReceipt:{chapters:2,paragraphs:6}})
    assert(snapshots.length>0)
    assert(snapshots.every(x=>!x.includes('仅在审批期显示')&&!x.includes('techcode-drafts')))
  }finally{job.stop();fs.rmSync(project,{recursive:true,force:true})}
})
