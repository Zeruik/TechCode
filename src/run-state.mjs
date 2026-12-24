// One run owns one turn. Only the desktop executor appends events. A receipt is
// for delivery of a command, not proof that a tool achieved its intended result.
import {randomUUID} from 'node:crypto'

import {empty,runId as id,terminalPhases as done,replayRun,projectRun,mayAffect} from './run-projection.mjs'
export {runSummary,replayRun,projectRun,mayAffect} from './run-projection.mjs'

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

export const uncertainEffect=turn=>!!turn.items?.some(i=>i.kind==='tool'&&(!i.done||i.tool==='Computer'&&i.unconfirmed===true)&&!i.denied&&mayAffect(i.tool))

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
