import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,projectRun,nextRunPhase,replayRun} from '../src/run-projection.mjs'
import {cases,phases,actions,reasons} from '../tools/run-contract/cases.mjs'

test('phase decision and complete v1 event admission agree with the independent finite table',()=>{
  const matrix=cases()
  assert.equal(matrix.length,1210)
  assert.equal(matrix.filter(row=>row.target).length,28)
  for(const {phase,action,reason,target} of matrix){
    const state={...empty('job','turn'),phase}
    const event={v:1,task:'job',run:'turn',seq:1,revision:0,epoch:1,at:42,operation:'op',kind:action,reason}
    const step=projectRun(state,event)
    const note=[phase,action,reason].join('/')
    assert.equal(nextRunPhase(phase,action,reason),target,note)
    if(!target)assert.equal(step,state,note)
    else{
      assert.equal(step.phase,target,note)
      assert.equal(step.revision,1)
      assert.equal(step.seq,1)
      assert.equal(step.epoch,['stop','recover'].includes(action)?2:1)
      assert.equal(step.seen.has('op'),true)
      assert.equal(projectRun(step,event),step)
    }
    assert.equal(state.seen.size,0)
    assert.equal(state.phase,phase)
  }
})

test('a stopped or resolved operation can never accept another event, including a fresh operation ID',()=>{
  const paths=[
    [['stop','cancel'],['cancelled','cancel']],
    [['wait','review'],['stop','cancel'],['cancelled','pending-effect']],
    [['verify','result'],['pass','verified']],
    [['fail','error']],
    [['recover','pending-effect']]
  ]
  for(const path of paths){
    const tape={v:1,task:'job',run:'run',events:[]}
    let state=empty(tape.task,tape.run)
    for(const [kind,reason] of [['enqueue','queue'],['start','request'],...path]){
      const {epoch,revision}=state
      const row={operation:'e'+revision,at:17,revision,epoch,seq:revision+1,kind,reason}
      tape.events.push(row)
      state=projectRun(state,{...row,v:tape.v,run:tape.run,task:tape.task})
      assert.deepEqual(replayRun(tape),state)
    }
    assert(phases.indexOf(state.phase)>=6)
    const {epoch,revision}=state
    for(const kind of actions)for(const reason of reasons){
      const row={operation:'new',at:22,revision,epoch,seq:revision+1,kind,reason}
      assert.throws(()=>replayRun({...tape,events:[...tape.events,row]}))
    }
  }
})

test('no implicit tag coercion or inherited action names',()=>{
  for(const value of [null,undefined,0,NaN,Symbol(),{},['pass'],'constructor','toString','__proto__']){
    assert.equal(nextRunPhase(value,'pass','verified'),undefined)
    assert.equal(nextRunPhase('checking',value,'verified'),undefined)
    assert.equal(nextRunPhase('checking','pass',value),undefined)
  }
})
