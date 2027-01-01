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
// Reason and event have to agree. In particular, an unsettled effect cannot
// certify success, even if the enclosing transcript says the turn is done.
const reasons={
  enqueue:'queue',start:'request',wait:'review',resume:'review',verify:'result',
  pass:'verified',fail:'error',stop:'cancel',cancelled:'cancel',recover:'restart'
}
const ref=/^[0-9a-f]{64}$/
const token=/^[a-zA-Z0-9_-]{1,100}$/
export const runId=x=>typeof x==='string'&&token.test(x)

export function nextRunPhase(phase,kind,reason){
  if(typeof phase!=='string'||typeof kind!=='string'||typeof reason!=='string'||!Object.hasOwn(transitions,phase)||
     !Object.hasOwn(transitions[phase],kind))return
  if(reason===reasons[kind])return transitions[phase][kind]
  if(reason==='pending-effect'&&(kind==='recover'||kind==='cancelled'||kind==='fail'))return 'unknown'
}

// The persisted form need not repeat its envelope on each row. If a row does
// carry an identifier, never erase a contradiction by spreading the header.
function matches(row,key,value,compact){
  return row[key]===value||(compact&&!Object.hasOwn(row,key))
}
function apply(state,event,compact){
  if(!event||typeof event!=='object'||Array.isArray(event)||!matches(event,'v',1,compact)||
     !matches(event,'task',state.task,compact)||!matches(event,'run',state.run,compact)||
     event.epoch!==state.epoch||event.revision!==state.revision||event.seq!==state.seq+1||
     !runId(event.operation)||state.seen.has(event.operation)||!Number.isSafeInteger(event.at)||event.at<0||
     (event.evidence!==undefined&&(typeof event.evidence!=='string'||!ref.test(event.evidence))))return
  const phase=nextRunPhase(state.phase,event.kind,event.reason)
  if(!phase)return
  // Only replay owns its accumulator. The public single-step projection
  // returns a new state and never mutates the caller's deduplication set.
  const next=compact?state:{...state,seen:new Set(state.seen)}
  next.seen.add(event.operation)
  next.phase=phase
  next.seq=event.seq
  next.revision++
  if(event.kind==='stop'||event.kind==='recover')next.epoch++
  return next
}

export const projectRun=(state,event)=>state&&apply(state,event,false)||state

export function empty(task,run){
  return {task,run,seq:0,epoch:1,revision:0,phase:'fresh',seen:new Set()}
}

export function replayRun(tape){
  if(tape?.v!==1||!runId(tape.task)||!runId(tape.run)||!Array.isArray(tape.events)||tape.events.length<1)
    throw Error('任务记录不完整，请核对原始对话。')
  const state=empty(tape.task,tape.run)
  for(const row of tape.events){
    if(!apply(state,row,true))throw Error('任务记录的顺序或版本不匹配。')
  }
  for(const key of ['phase','epoch','revision']){
    if(Object.hasOwn(tape,key)&&tape[key]!==state[key])throw Error('任务记录的顺序或版本不匹配。')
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

// Use a view copy only. A saved "done" label cannot override an unfinished or
// contradictory journal. Older, pre-journal chats keep their historical label.
// Never feed this display fallback into a retry, approval or reconciliation.
export const reviewMessage='操作结果待核对。请先检查文件或目标应用，再决定是否重试。'
export function presentedTurn(turn){
  if(turn?.status!=='done'||turn.execution===undefined||runSummary(turn)?.phase==='done')return turn
  return {...turn,status:'error',error:reviewMessage,runNeedsReview:true,
    accepted:false,goal:undefined,artifacts:undefined}
}
