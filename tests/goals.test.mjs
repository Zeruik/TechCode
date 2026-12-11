import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {execute} from '../src/actions.mjs'
import {grantKey} from '../src/grants.mjs'
import {safeProject} from '../src/paths.mjs'
import {Store} from '../src/store.mjs'
import {startGoal,finishGoal,report,proceed} from '../src/goals.mjs'
import {runAgent} from '../src/framework.mjs'

function fixture(){
  fs.mkdirSync('qa',{recursive:true})
  const base=fs.realpathSync(fs.mkdtempSync('qa/goals-'))
  const project=path.join(base,'Project'),folder=path.join(base,'Notes')
  fs.mkdirSync(project);fs.mkdirSync(folder)
  const file=path.join(folder,'readme.txt')
  fs.writeFileSync(file,'source')
  return {base,project,folder,file}
}
const makeGoal=()=>startGoal({text:'核验目录',limit:1})
test('Goal continuation has a budget; only the user can accept',()=>{
  for(const limit of [-1,11,1.5,'2'])assert.throws(()=>startGoal({text:'check',limit}))
  const g=makeGoal()
  assert.throws(()=>report(g,{state:'done',evidence:'model-approved'}))
  assert.throws(()=>report(g,{state:'review',evidence:'sk-'+'a'.repeat(30)}))
  report(g,{state:'active',evidence:'checked'})
  assert(proceed(g))
  assert(!proceed(g))
  finishGoal({goal:g,status:'done',start:100,end:123})
  assert.equal(g.state,'paused')
  const chat={turns:[{goal:g}]}
  assert.throws(()=>startGoal({text:'try',limit:1,previous:'other'},chat))
  const next=startGoal({text:g.text,limit:0,previous:g.id},chat)
  assert.equal(next.elapsed,23)
  assert.equal(next.used,g.used)
  assert.equal(proceed(next),false)
  assert.notEqual(g.id,next.id)
  report(next,{state:'review',evidence:'verified'})
  assert.equal(g.steps.length,1)
  assert(!proceed(next))
  assert.throws(()=>report(next,{state:'active',evidence:'ignore review'}))
  finishGoal({goal:next,status:'done',start:20,end:30})
  assert.equal(next.state,'review')
  assert.equal(next.elapsed,33)
})

test('Restart pauses unfinished goals and stops their workers without losing saved evidence',()=>{
  const {project,base}=fixture(),dir=path.join(base,'profile')
  const store=new Store(dir,project)
  store.select('local','test-model')
  const records=['queued','running','done'].map(status=>{
    store.project(project)
    const goal=makeGoal()
    report(goal,{state:status==='done'?'review':'active',evidence:'step 1'})
    const chat=store.begin(goal.text,[],{goal})
    const t=chat.turns.at(-1)
    t.status=status
    if(status==='running')t.workers=[{status:'approval',name:'worker'}]
    store.save(chat)
    return chat.id
  })
  const restarted=new Store(dir,project)
  for(const [index,id] of records.entries()){
    const turn=restarted.get(id).turns.at(-1)
    assert.equal(turn.status,index===2?'done':'stopped')
    assert.equal(turn.goal.state,index===2?'review':'paused')
    assert.equal(turn.goal.steps[0].evidence,'step 1')
    if(index===1)assert.equal(turn.workers[0].status,'stopped')
  }
})

test('Linked roots enforce individual file approvals even in full access, remain read-only for workers, and recheck before writing',async()=>{
  const {project,folder,file}=fixture()
  const mode='review',questions=[]
  const c={project,folders:[folder],mode,signal:new AbortController().signal,allowWrite:()=>true,allowFull:()=>true,
    announce(){},auto(){assert.fail('unexpected automatic write')},confirm:q=>{questions.push(q);return false}}
  const call=(name,extra={},config={})=>execute({...c,...config},{name,input:{file_path:file,...extra}})
  assert.equal(await call('Read',{}, {worker:{}}),'source')
  fs.writeFileSync(path.join(folder,'.env'),'hidden')
  fs.linkSync(path.join(folder,'.env'),path.join(folder,'alias'))
  for(const f of ['.env','alias','../elsewhere'])await assert.rejects(call('Read',{file_path:path.join(folder,f)}))
  const write={content:'updated'}
  await assert.rejects(call('Write',write,{worker:{}}))
  await assert.rejects(call('Write',write,{mode:'read'}))
  assert.equal(questions.length,0)
  await assert.rejects(call('Read',{}, {folders:[]}),/拒绝/)
  assert.match(questions.pop().summary,/项目外只读访问/)
  assert.equal(await call('Read',{}, {folders:[],confirm:()=>true}),'source')
  const found=await execute({...c,folders:[],confirm:()=>true},{name:'Glob',input:{path:folder,pattern:'**/*'}})
  assert(found.includes(folder)&&found.includes(path.basename(file)))
  assert(!found.includes('.env'))
  await assert.rejects(call('Read',{}, {folders:[],worker:{}}))
  await assert.rejects(call('Write',write,{folders:[],confirm:()=>true}))
  await assert.rejects(call('Write',write),/拒绝/)
  assert.equal(fs.readFileSync(file,'utf8'),'source')
  assert.equal(questions[0].linked,true)
  assert.equal(questions[0].summary,file)
  assert.equal(grantKey({project},{mode},{tool:'Write',...questions[0]}),null)
  for(const dir of ['.git','.ssh','.aws/config'])assert.throws(()=>safeProject(path.resolve(folder,dir)))
  await assert.rejects(call('Bash',{command:'echo permission-test'}),/拒绝/)
  assert.equal(questions[1].linked,true)
  assert.equal(grantKey({project},{mode},{tool:'Bash',...questions[1]}),null)
  await assert.rejects(call('Write',write,{confirm(){fs.writeFileSync(file,'newer');return true}}),/修改/)
  assert.equal(fs.readFileSync(file,'utf8'),'newer')
})

test('Goal continuation cannot retry an identical denied action or run tools after review',async()=>{
  const {folder,file,project}=fixture(),write=['Write',{file_path:file,content:'overwritten'}]
  async function run(script){
    const goal=makeGoal(),events=[],requests=[],asked=[]
    const result=runAgent({project,folders:[folder],mode:'review',provider:'openai',key:'sk-'+'x'.repeat(50),
      model:'gpt-6.2-astra',prompt:goal.text,goal,controller:new AbortController(),allowFull:()=>true,
      emit:e=>events.push(e),ask:q=>{asked.push(q);return false},
      request:async(url,opts)=>{
        requests.push(JSON.parse(opts.body))
        const reply=script.shift()
        const output=Array.isArray(reply)?[{type:'function_call',name:reply[0],arguments:JSON.stringify(reply[1]),call_id:crypto.randomUUID()}]:
          [{type:'message',content:[{type:'output_text',text:reply}]}]
        return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
      }})
    return {result,goal,events,asked,requests}
  }
  const denied=await run([write,'检查结果',write])
  await assert.rejects(denied.result,/停止重试/)
  assert.equal(denied.asked.length,1)
  assert.equal(denied.goal.used,1)
  assert.equal(fs.readFileSync(file,'utf8'),'source')
  const review=await run([['GoalStatus',{state:'review',evidence:'核验完成'}],write,'待验收'])
  await review.result
  assert.equal(review.goal.state,'review')
  assert.equal(review.asked.length,0)
  assert.ok(!review.requests[1].tools?.length)
  assert.ok(review.events.some(e=>e.type==='toolResult'&&e.failed))
  assert.equal(fs.readFileSync(file,'utf8'),'source')
})
