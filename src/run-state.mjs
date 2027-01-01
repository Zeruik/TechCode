// One run owns one turn. Only the desktop executor appends events. A receipt is
// for delivery of a command, not proof that a tool achieved its intended result.
import {randomUUID} from 'node:crypto'

import {unconfirmedTool,empty,runId as id,runTarget,terminalPhases as done,replayRun,projectRun,mayAffect} from './run-projection.mjs'
export {runSummary,replayRun,projectRun,mayAffect} from './run-projection.mjs'

// A lease is process-local. Restoring a valid transcript is never authority
// to resume a writer, even if a replaced snapshot has the very same IDs.
const writers=new WeakMap()

// Keep only opaque identifiers and bounded reason codes in this log. The compact
// representation omits the stable envelope repeated on every event.
export function createRun(turn){
  const run=id(turn.id)?turn.id:randomUUID()
  if(turn.id==null)turn.id=run
  const task=runTarget(turn)
  turn.execution={v:1,task,run,events:[]}
  advanceRun(turn,'enqueue','queue',turn.at)
  return turn.execution
}
export function advanceRun(turn,kind,reason,at=Date.now(),evidence){
  const tape=turn.execution
  if(!tape||tape.run!==turn.id||tape.task!==runTarget(turn)||!Array.isArray(tape.events))return false
  const writer=writers.get(turn)
  if(writer&&!ownsTape(turn,writer))return false
  let state
  try{state=tape.events.length?replayRun(tape):empty(tape.task,tape.run)}
  catch{return false}
  const row={seq:state.seq+1,revision:state.revision,epoch:state.epoch,operation:randomUUID(),kind,reason,
    at:Number.isSafeInteger(at)&&at>=0?at:Date.now(),...(evidence?{evidence}:{})}
  const next=projectRun(state,{...row,v:tape.v,task:tape.task,run:tape.run})
  if(next===state)return false
  tape.events.push(row)
  tape.phase=next.phase
  tape.revision=next.revision
  tape.epoch=next.epoch
  if(writer){
    if(kind==='wait'||kind==='resume'){
      writer.last=row
      writer.phase=next.phase
    }else writers.delete(turn)
  }
  return true
}

export function startRun(turn){
  if(turn.runNeedsReview||!advanceRun(turn,'start','request'))return
  const tape=turn.execution
  const lease=Object.freeze({run:tape.run,task:tape.task,epoch:tape.epoch})
  writers.set(turn,{lease,tape,events:tape.events,last:tape.events.at(-1),phase:tape.phase})
  return lease
}

// Hot path for streamed replies. Compare the live writer's position without
// replaying the log per token. Full history is checked on every transition.
function ownsTape(turn,{lease,tape,events,last,phase}){
  return turn.id===lease.run&&runTarget(turn)===lease.task&&tape===turn.execution&&tape.v===1&&tape.task===lease.task&&
    tape.run===lease.run&&tape.epoch===lease.epoch&&tape.phase===phase&&tape.events===events&&
    events.length===tape.revision&&events.at(-1)===last&&last.seq===tape.revision
}
export function mayCommit(turn,lease){
  const writer=writers.get(turn)
  return !!writer&&writer.lease===lease&&!turn.runNeedsReview&&ownsTape(turn,writer)
}

export const uncertainEffect=turn=>!!turn.items?.some(i=>i.kind==='tool'&&(!i.done||unconfirmedTool(i))&&!i.denied&&mayAffect(i.tool))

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
