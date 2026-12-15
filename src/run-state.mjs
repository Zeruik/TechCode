// One run owns one turn. Only the desktop executor appends events. A receipt is
// for delivery of a command, not proof that a tool achieved its intended result.
import {randomUUID} from 'node:crypto'

const transitions={
  fresh:{enqueue:'queued'},
  queued:{start:'running',stop:'stopping',recover:'stopped'},
  running:{wait:'waiting',verify:'checking',stop:'stopping',recover:'stopped',fail:'failed'},
  waiting:{resume:'running',stop:'stopping',recover:'stopped',fail:'failed'},
  stopping:{cancelled:'stopped',recover:'stopped'},
  checking:{pass:'done',fail:'failed',stop:'stopping',recover:'stopped'},
}
const done=new Set(['failed','done','stopped','unknown'])
const reasonCodes=new Set(['request','review','cancel','restart','pending-effect','result','error','verified','queue'])
const ref=/^[0-9a-f]{64}$/
const token=/^[a-zA-Z0-9_-]{1,100}$/
const id=x=>typeof x==='string'&&token.test(x)

function reduce(state,event,owned=false){
  if(!state||!event||event.v!==1||event.task!==state.task||event.run!==state.run||event.epoch!==state.epoch||
     event.revision!==state.revision||event.seq!==state.seq+1||!id(event.operation)||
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

function empty(task,run){
  return {task,run,seq:0,epoch:1,revision:0,phase:'fresh',seen:new Set()}
}

export function replayRun(tape){
  if(tape?.v!==1||!id(tape.task)||!id(tape.run)||!Array.isArray(tape.events)||tape.events.length<1)
    throw Error('任务记录不完整，请核对原始对话。')
  let state=empty(tape.task,tape.run)
  for(const row of tape.events){
    const next=reduce(state,{...row,v:tape.v,task:tape.task,run:tape.run},true)
    if(next===state)throw Error('任务记录的顺序或版本不匹配。')
    state=next
  }
  return state
}

// Keep only opaque identifiers and bounded reason codes in this log. The compact
// representation omits the stable envelope repeated on every event.
export function createRun(turn){
  const run=id(turn.id)?turn.id:randomUUID()
  const root=turn.goal?.root||turn.goal?.id
  const task=id(root)?root:run
  turn.execution={v:1,task,run,events:[]}
  advanceRun(turn,'enqueue','queue',turn.at)
  return turn.execution
}
export function advanceRun(turn,kind,reason,at=Date.now(),evidence){
  const tape=turn.execution
  const state=tape.events.length?replayRun(tape):empty(tape.task,tape.run)
  const row={seq:state.seq+1,revision:state.revision,epoch:state.epoch,operation:randomUUID(),kind,reason,
    at:Number.isSafeInteger(at)&&at>=0?at:Date.now(),...(evidence?{evidence}:{})}
  const next=projectRun(state,{...row,v:tape.v,task:tape.task,run:tape.run})
  if(next===state)return false
  tape.events.push(row)
  tape.phase=next.phase
  tape.revision=next.revision
  tape.epoch=next.epoch
  return true
}

export function mayCommit(turn,lease){
  const tape=turn.execution
  return !!tape&&lease.run===tape.run&&lease.epoch===tape.epoch&&
    (tape.phase==='running'||tape.phase==='waiting')
}

const passive=new Set(['Read','Glob','Grep','GoalStatus','TextStats','JsonCheck','WebSearch','AskUser','UseSkill','Environment'])
export const mayAffect=tool=>!passive.has(tool)
export const uncertainEffect=turn=>!!turn.items?.some(i=>i.kind==='tool'&&!i.done&&!i.denied&&mayAffect(i.tool))

export function recoverRun(turn){
  // The v2 transcript is the compatibility boundary. Never resume an old call.
  const uncertain=uncertainEffect(turn)
  try{
    if(turn.execution){
      const state=replayRun(turn.execution)
      if(done.has(state.phase)||!advanceRun(turn,'recover',uncertain?'pending-effect':'restart',turn.end))
        throw Error('terminal event')
    }
  }catch{
    // Preserve the malformed tape for inspection, but never trust its projection.
    turn.runNeedsReview=true
  }
  if(uncertain)turn.runNeedsReview=true
  turn.status='stopped'
}

// Keep only the failed turn identity in memory. The last durable transcript
// still owns drafts, grants and attachments. Never replay the original request.
export function markStorageFailure(chat){
  const t=chat.turns.at(-1)
  chat.paused=true
  t.runNeedsReview=true
  t.status='error'
  t.error='对话未保存，请检查磁盘空间。'
  if(t.goal){t.goal.state='paused';t.goal.reason='uncertain'}
}

export function runSummary(t){
  if(t.runNeedsReview)return {phase:'unknown'}
  if(!t.execution)return
  try{
    const {run,task,phase,revision,epoch}=replayRun(t.execution)
    if(run!==t.id)return {phase:'unknown'}
    return {v:1,run,task,phase,revision,epoch}
  }catch{return {phase:'unknown'}}
}
