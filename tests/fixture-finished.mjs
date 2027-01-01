import assert from 'node:assert/strict'
import {advanceRun} from '../src/run-state.mjs'

// Store.begin enqueues a real run. A "done" label alone would exercise a
// disputed result, not the successful fixture required by downstream tests.
export function finishFixture(turn){
  assert.equal(turn.execution?.phase,'queued')
  for(const [kind,reason] of [['start','request'],['verify','result'],['pass','verified']])
    assert(advanceRun(turn,kind,reason))
  turn.status='done'
}
