import {test} from 'node:test'
import assert from 'node:assert/strict'
import {grantKey} from '../src/grants.mjs'
import {agentRows,roundItems} from '../src/agent-history.mjs'
import {teamFor,teamKey,validateTeam} from '../src/team.mjs'
import {Jobs} from '../src/jobs.mjs'

test('autonomous delegation requires a safe model and respects saved opt-outs',()=>{
  const model='gpt-6.2-astra'
  const s={provider:'openai',models:{openai:model},catalog:{openai:{items:[{id:model}]}}}
  assert(teamFor(s).enabled)
  assert(!teamFor({...s,catalog:{}}).enabled)
  assert(!teamFor({...s,teams:{[teamKey(s)]:{enabled:false}}}).enabled)
  assert(!teamFor({...s,current:{turns:[{model,team:{enabled:false}}]}}).enabled)
  assert.throws(()=>validateTeam(s,{...teamFor(s),faces:[3,3]}))
  assert.throws(()=>validateTeam(s,{...teamFor(s),faces:[999]}))
})

test('exact grants bind identity, workspace, platform, model, command and both sides of a patch',()=>{
  const chat={id:'a',project:'first',provider:'openai'},turn={model:'m',mode:'review'}
  const cmd={tool:'Bash',summary:'printf ok'}
  const hash=grantKey(chat,turn,cmd)
  assert(hash)
  for(const scope of [{id:'b'},{project:'other'},{provider:'local'}])
    assert.notEqual(grantKey({...chat,...scope},turn,cmd),hash)
  assert.notEqual(grantKey(chat,{...turn,model:'second'},cmd),hash)
  assert.notEqual(grantKey(chat,turn,{...cmd,summary:'printf OK'}),hash)
  for(const change of [{timer:true},{plan:true},{mode:'read'}])assert.equal(grantKey(chat,{...turn,...change},cmd),null)
  for(const tool of ['CreateSkill','Browser','Schedule','Remember','mcp__tool','AskUser'])assert.equal(grantKey(chat,turn,{...cmd,tool}),null)
  const q={tool:'Write',summary:'file.txt',patch:{before:'A',after:'B'}}
  assert.equal(grantKey(chat,turn,{...q,requestedBy:'worker'}),null)
  assert.equal(grantKey(chat,turn,{...q,linked:true}),null)
  assert.notEqual(grantKey(chat,turn,{...q,linked:true,roots:['a']}),grantKey(chat,turn,{...q,linked:true,roots:['b']}))
  for(const change of [{before:'X'},{after:'Y'}])
    assert.notEqual(grantKey(chat,turn,{...q,patch:{...q.patch,...change}}),grantKey(chat,turn,q))
})

test('worker activity stays out of parent text and prior assignments survive reassignment',async()=>{
  const t={id:'turn',items:[]},chat={id:'chat',project:process.cwd(),turns:[t]}
  const job=new Jobs({save(){}},()=>{})
  job.launch(chat,'',{},async({emit})=>{
    for(const round of ['first','second']){
      const worker={name:'reviewer',avatar:2,task:round,round}
      emit({type:'worker',worker:{...worker,status:'queued'}})
      emit({type:'worker',worker:{...worker,status:'running'}})
      emit({type:'workerStep',round})
      emit({type:'tool',tool:'Read',callId:round,round,worker:worker.name,summary:round})
      emit({type:'toolResult',text:'result',callId:round,round})
      emit({type:'workerText',part:round+'text',delta:'visible',round})
      emit({type:'worker',worker:{...worker,status:'done',result:'visible'}})
    }
    return {session:'done'}
  })
  await job.done
  assert.equal(t.status,'done',t.error)
  assert(t.items.every(x=>x.kind==='tool'))
  const saved=JSON.parse(JSON.stringify(chat)),rows=agentRows(saved)
  assert.equal(rows.total,1)
  const {turn,worker:w}=rows.history[0]
  assert.equal(w.past.length,1)
  for(const a of [w.past[0],w]){
    assert.equal(a.steps,1)
    const items=roundItems(turn,w,a)
    assert.equal(items.length,2)
    assert.equal(items[0].round,a.round)
    assert.equal(items[1].content,'visible')
    assert(a.end>=a.start&&items[0].end>=items[0].start)
  }
})

test('the same role reads as one agent across turns while storage stays per turn',()=>{
  const mk=(id,name,status,start)=>({id,end:start+5,items:[],workers:[{name,avatar:3,status,start,end:start+5,task:id}]})
  const chat={turns:[mk('t1','架构师','done',1),mk('t2','架构师','done',10),mk('t3','测试核对','done',20)]}
  const rows=agentRows(chat)
  assert.equal(rows.total,2)
  const role=rows.history.find(r=>r.name==='架构师')
  assert.equal(role.roundCount,2)
  assert.equal(role.rounds.length,2)
  assert.equal(role.latestTurn.id,'t2')
  assert.equal(role.worker.name,'架构师')
})
