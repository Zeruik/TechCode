// Read-only run projection shared by the executor and views. No credentials,
// storage access or action dispatch belong on this side of the boundary.
export const terminalPhases=new Set(['failed','done','stopped','unknown'])
const ref=/^[0-9a-f]{64}$/
const token=/^[a-zA-Z0-9_-]{1,100}$/
export const runId=x=>typeof x==='string'&&token.test(x)
export function runTarget(turn){
  const root=turn.goal?.root||turn.goal?.id
  return runId(root)?root:turn.id
}

// Strict tag comparisons keep invalid values out, including inherited names.
// A terminal event with an unsettled effect must never certify completion.
export function nextRunPhase(phase,kind,reason){
  const active=phase==='running'||phase==='waiting'||phase==='checking'
  switch(kind){
    case 'enqueue':return phase==='fresh'&&reason==='queue'?'queued':undefined
    case 'start':return phase==='queued'&&reason==='request'?'running':undefined
    case 'wait':return phase==='running'&&reason==='review'?'waiting':undefined
    case 'resume':return phase==='waiting'&&reason==='review'?'running':undefined
    case 'verify':return phase==='running'&&reason==='result'?'checking':undefined
    case 'pass':return phase==='checking'&&reason==='verified'?'done':undefined
    case 'stop':return (active||phase==='queued')&&reason==='cancel'?'stopping':undefined
    case 'fail':
      if(!active)return
      return reason==='error'?'failed':reason==='pending-effect'?'unknown':undefined
    case 'cancelled':
      if(phase!=='stopping')return
      return reason==='cancel'?'stopped':reason==='pending-effect'?'unknown':undefined
    case 'recover':
      if(!active&&phase!=='queued'&&phase!=='stopping')return
      return reason==='restart'?'stopped':reason==='pending-effect'?'unknown':undefined
  }
}

function apply(state,event,compact){
  if(!event||typeof event!=='object'||Array.isArray(event))return
  // Compact rows omit the common envelope. An explicit contradiction is
  // still invalid. A live event always requires the entire envelope.
  if(compact){
    if(('v' in event&&event.v!==1)||('task' in event&&event.task!==state.task)||
       ('run' in event&&event.run!==state.run))return
  }else if(event.v!==1||event.task!==state.task||event.run!==state.run)return
  if(event.epoch!==state.epoch||event.revision!==state.revision||event.seq!==state.seq+1||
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
    if(run!==t.id||task!==runTarget(t))return {phase:'unknown'}
    return {v:1,run,task,phase,revision,epoch}
  }catch{return {phase:'unknown'}}
}

// Use a view copy only. A saved "done" label cannot override an unfinished or
// contradictory journal. Older, pre-journal chats keep their historical label.
// Never feed this display fallback into a retry, approval or reconciliation.
export const reviewMessage='操作结果待核对。请先检查文件或目标应用，再决定是否重试。'
export const completedRun=turn=>turn?.status==='done'&&!turn.runNeedsReview&&
  (turn.execution===undefined||runSummary(turn)?.phase==='done')

export const disputedCompletion=turn=>turn?.status==='done'&&!completedRun(turn)

export function presentedTurn(turn){
  if(!disputedCompletion(turn))return turn
  return {...turn,status:'error',error:reviewMessage,runNeedsReview:true,
    accepted:false,goal:undefined,artifacts:undefined}
}

// The desktop can still show the saved answer. A new model must not receive
// that answer, worker handoff or file claim as proof of a disputed effect.
export function contextTurn(turn){
  const view=presentedTurn(turn)
  if(view===turn)return turn
  return {...view,items:[{kind:'text',content:reviewMessage}],workers:[],carried:undefined}
}
