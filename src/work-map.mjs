// Pure view over a single run. A group denotes the siblings actually dispatched
// by one Delegate, never a dependency inferred from proximity or model prose.
import {runSummary,mayAffect,unconfirmedTool} from './run-projection.mjs'

const actionKinds=new Set(['Read','Glob','Grep','Write','Edit','Search','WebSearch','CreateOffice','CreateVideo','UseSkill','Bash',
  'Schedule','AskUser','GoalStatus','Browser','Computer','Environment','TextStats','JsonCheck','Delegate'])
const write=k=>k==='Write'||k==='Edit'
const receipt=/^[0-9a-f]{64}$/
const demanding=/(?:核对|对比|比对|汇总|校对|合并|compare|cross.check|combine|reconcile)/iu
const deliver=/(?:写成|输出|整理|报告|制表|并生成|导出|另存|修改|制作|生成|report|create|export|save as|produce)/iu
const sources=/(?:[两二三四五六七八九多]|[2-9]\d*)\s*(?:份|张|组|个|章|页|段|表|本|源)|\b(?:two|three|multiple|[2-9]\d*)\s+(?:files?|sources?|sheets?|documents?)\b/iu

export function suggestMap(t,actions){
  if(t.borrowed||!t.execution)return
  if(t.workers?.length)return 'team'
  if(t.wordProgress?.total||t.goal?.steps?.length>1)return 'plan'
  const text=typeof t.prompt==='string'?t.prompt.slice(0,1500):''
  if((sources.test(text)||t.media?.length>1||t.files?.length>1)&&demanding.test(text)&&deliver.test(text))return 'sources'
  const tools=(actions||t.items?.filter(x=>x?.kind==='tool')||[]).filter(x=>x.tool!=='UseSkill')
  if(tools.length>=2&&tools.some(i=>mayAffect(i.tool))&&new Set(tools.map(i=>i.tool)).size>1)return 'steps'
}

// A received tool result is evidence of a reply. Only an independent check
// qualifies as verification. A failed optional input never certifies a branch.
export function resolveJoin(nodes,join='all'){
  const required=nodes.filter(x=>!x.optional)
  const missing=required.filter(x=>x.state!=='verified')
  const optional=nodes.length-required.length-nodes.filter(x=>x.optional&&x.state==='verified').length
  const satisfied=required.length>0&&(join==='any'?missing.length<required.length:join==='all'&&!missing.length)
  return {ready:satisfied,missing:satisfied?[]:missing.map(x=>x.id),optional}
}

function actionState(i,run,proof){
  if(i.denied)return 'denied'
  if(unconfirmedTool(i))return 'unknown'
  if(i.failed)return 'failed'
  if(!i.done){
    if(['unknown','stopped','done','failed'].includes(run.phase)||i.end)return mayAffect(i.tool)?'unknown':'stopped'
    if(i.askedAt&&i.denied==null&&run.phase==='waiting')return 'waiting'
    return run.phase==='stopping'?'stopping':'running'
  }
  if(write(i.tool)&&proof?.file===i.summary){
    return proof.verified===true&&typeof proof.sha256==='string'&&receipt.test(proof.sha256)?'verified':'changed'
  }
  if(i.tool==='CreateVideo'&&i.video?.frames>0&&receipt.test(i.video.sha256))return 'verified'
  if(i.tool==='CreateOffice'&&(i.verifiedParagraphs>0||i.verifiedSlides>0)&&i.office&&receipt.test(i.office.sha256))return 'verified'
  return 'received'
}
const incomplete=s=>['waiting','stopping','queued','running'].includes(s)
const attention=s=>['unknown','changed','denied','failed','partial'].includes(s)
const activeRank=s=>s==='waiting'?5:incomplete(s)?4:s==='unknown'||s==='changed'?3:attention(s)?2:1

function build(t,run,tools){
  const evidence=new Map()
  if(Array.isArray(t.artifacts))for(const f of t.artifacts)if(f?.callId)evidence.set(f.callId,f)
  let sequence=run.revision,at=t.execution.events.at(-1).at
  const observed=(stamp)=>{if(Number.isSafeInteger(stamp)&&stamp>at)at=stamp}
  const rounds=new Map(),children=new Map()
  const lanes=new Map()
  for(const w of t.workers||[]){
    for(const record of [...(w?.past||[]),w]){
      if(!record?.round||!record.delegateId||rounds.has(record.round))continue
      const lane={role:lanes.size+1,try:1,record}
      const key=record.name
      const previous=lanes.get(key)
      if(previous){lane.role=previous.role;lane.try=previous.try+1}
      lane.id='w'+lane.role+'-'+lane.try
      lanes.set(key,lane)
      rounds.set(record.round,lane)
      const group=children.get(record.delegateId)||[]
      group.push(lane)
      children.set(record.delegateId,group)
    }
  }
  const actions=[],byRound=new Map(),keys=new Set()
  let broken=false
  for(const [index,i] of tools.entries()){
    if(!i.id||keys.has(i.id)){broken=true;continue}
    keys.add(i.id)
    const id='a'+(index+1)
    const proof=evidence.get(i.id)
    const state=actionState(i,run,proof)
    observed(i.start);observed(i.askedAt);observed(i.end)
    sequence+=1+Number(!!i.done)+Number(!!i.askedAt)+Number(i.denied!=null)+Number(!!proof)
    const node={id,kind:actionKinds.has(i.tool)?i.tool:'tool',state}
    if(i.round&&rounds.has(i.round)){
      const list=byRound.get(i.round)||[]
      list.push(node);byRound.set(i.round,list)
    }else actions.push([i,node])
  }
  const nodes=[]
  for(const [i,node] of actions){
    const batch=i.tool==='Delegate'?children.get(i.id):null
    if(!batch?.length){nodes.push(node);continue}
    const paths=[]
    for(const {id,role,try:attempt,record:r} of batch){
      const rows=byRound.get(r.round)||[]
      observed(r.start);observed(r.runAt);observed(r.end)
      sequence+=1+Number(!!r.runAt)+Number(!!r.end)
      const files=rows.filter(x=>write(x.kind)&&!['failed','denied','stopped'].includes(x.state))
      const checked=resolveJoin(files)
      const states={queued:'queued',approval:'waiting',running:'running',done:'received',error:'failed',stopped:'stopped'}
      let state=Object.hasOwn(states,r.status)?states[r.status]:'unknown'
      if(rows.some(x=>x.state==='unknown'||x.state==='changed'))state='unknown'
      // The role can still have failed after a good write. A file check
      // says nothing about the role's reply, remaining tasks or quality.
      paths.push({id,kind:'role',state,role,attempt,parent:node.id,...(checked.ready?{filesChecked:files.length}:{})})
      nodes.push(paths.at(-1),...rows.map(x=>({...x,parent:id})))
    }
    if(node.state==='received'&&paths.some(x=>!['verified','received'].includes(x.state)))node.state='partial'
    nodes.push({...node,join:paths.length})
    children.delete(i.id)
  }
  if(children.size)broken=true
  return {nodes,broken,at,sequence}
}

// Mobile output is bounded. Only allowlisted action codes, ordinals, counters
// and time leave the desktop. Do not copy worker names, summaries, tool IDs,
// paths, arguments, prompts, patches, errors or discretionary model metadata.
export function workMap(t,{manual=false,limit=24}={}){
  try{
    if(!t.execution||t.borrowed)return
    const tools=(t.items||[]).filter(i=>i?.kind==='tool')
    const reason=suggestMap(t,tools)
    if(!reason&&!manual)return
    const run=runSummary(t.runNeedsReview?{id:t.id,execution:t.execution}:t)
    if(t.runNeedsReview&&run)run.phase='unknown'
    if(!run?.v)return {v:1,reason:reason||'manual',phase:'unknown',total:0,nodes:[],check:1}
    const {nodes,at,sequence,broken}=build(t,run,tools)
    const keep=Math.min(200,Math.max(1,Math.floor(limit)||1))
    const order=nodes.length>keep?new Set([...nodes].reverse().sort((a,b)=>activeRank(b.state)-activeRank(a.state)).slice(0,keep)):null
    return {v:1,reason:reason||'manual',phase:broken?'unknown':run.phase,
      at,sequence,total:nodes.length,check:nodes.filter(x=>attention(x.state)).length+Number(broken),
      verified:nodes.filter(x=>x.kind!=='role'&&x.state==='verified').length,
      nodes:order?nodes.filter(n=>order.has(n)):nodes}
  }catch{
    // Damaged or incompatible history must not take down chat or permit a retry.
    return {v:1,reason:'manual',phase:'unknown',total:0,nodes:[],check:1}
  }
}

// Bound history-card memory to the row lifetime. Never attach the source
// turn, prompts or a file name to a mobile overview. UI-only, no grants.
const overview=new WeakMap()
export function indexWork(row,turn){
  if(!turn?.execution||turn.borrowed||turn.status==='running')return
  const projection=workMap(turn,{limit:3})
  if(projection)overview.set(row,projection)
}
export function overviewFor(row,running){
  return running?workMap(running,{limit:3}):overview.get(row)
}
