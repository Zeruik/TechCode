// Read-only run projection shared by the executor and views. No credentials,
// storage access or action dispatch belong on this side of the boundary.
const transitions={
  fresh:{enqueue:'queued'},
  queued:{start:'running',stop:'stopping',recover:'stopped'},
  running:{wait:'waiting',verify:'checking',stop:'stopping',recover:'stopped',fail:'failed'},
  waiting:{resume:'running',stop:'stopping',recover:'stopped',fail:'failed'},
  stopping:{cancelled:'stopped',recover:'stopped'},
  checking:{pass:'done',fail:'failed',stop:'stopping',recover:'stopped'},
}
export const terminalPhases=new Set(['failed','done','stopped','unknown'])
const reasonCodes=new Set(['request','review','cancel','restart','pending-effect','result','error','verified','queue'])
const ref=/^[0-9a-f]{64}$/
const token=/^[a-zA-Z0-9_-]{1,100}$/
export const runId=x=>typeof x==='string'&&token.test(x)

function reduce(state,event,owned=false){
  if(!state||!event||event.v!==1||event.task!==state.task||event.run!==state.run||event.epoch!==state.epoch||
     event.revision!==state.revision||event.seq!==state.seq+1||!runId(event.operation)||
     typeof event.kind!=='string'||!Object.hasOwn(transitions,state.phase)||
     !Object.hasOwn(transitions[state.phase],event.kind)||!reasonCodes.has(event.reason)||
     !Number.isSafeInteger(event.at)||event.at<0||state.seen.has(event.operation))return state
  if(event.evidence!==undefined&&(typeof event.evidence!=='string'||!ref.test(event.evidence)))return state
  let phase=transitions[state.phase][event.kind]
  if(['recover','cancelled','fail'].includes(event.kind)&&event.reason==='pending-effect')phase='unknown'
  const revoked=event.kind==='stop'||event.kind==='recover'
  const seen=owned?state.seen:new Set(state.seen)
  seen.add(event.operation)
  return {...state,seq:event.seq,revision:state.revision+1,phase,epoch:state.epoch+Number(revoked),seen}
}

export const projectRun=(state,event)=>reduce(state,event)

export function empty(task,run){
  return {task,run,seq:0,epoch:1,revision:0,phase:'fresh',seen:new Set()}
}

export function replayRun(tape){
  if(tape?.v!==1||!runId(tape.task)||!runId(tape.run)||!Array.isArray(tape.events)||tape.events.length<1)
    throw Error('任务记录不完整，请核对原始对话。')
  let state=empty(tape.task,tape.run)
  for(const row of tape.events){
    const next=reduce(state,{...row,v:tape.v,task:tape.task,run:tape.run},true)
    if(next===state)throw Error('任务记录的顺序或版本不匹配。')
    state=next
  }
  return state
}

const passive=new Set(['Read','Glob','Grep','GoalStatus','TextStats','JsonCheck','WebSearch','AskUser','UseSkill','Environment'])
export const mayAffect=tool=>!passive.has(tool)
// Once input reaches the OS, a missing readback is neither a negative receipt
// nor evidence of success. Never infer the effect from a tool error string.
export const unconfirmedTool=i=>i.kind==='tool'&&!i.denied&&(
  i.tool==='Computer'&&(i.unconfirmed===true||!i.done&&!!i.end)||
  typeof i.tool==='string'&&i.tool.startsWith('mcp__')&&i.unconfirmed===true)
export const returnedTool=i=>i.kind==='tool'&&i.done&&!i.denied&&!i.failed&&!unconfirmedTool(i)
export const hasPluginReceipt=t=>t.pluginReconciled||t.items?.some(i=>i.mcpTask?.checked&&i.done)

export function runSummary(t){
  if(t.runNeedsReview)return {phase:'unknown'}
  if(!t.execution)return
  try{
    const {run,task,phase,revision,epoch}=replayRun(t.execution)
    if(run!==t.id)return {phase:'unknown'}
    return {v:1,run,task,phase,revision,epoch}
  }catch{return {phase:'unknown'}}
}
