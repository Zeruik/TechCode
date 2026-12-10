import test from 'node:test'
import assert from 'node:assert/strict'
import {releaseBlockers,releaseChecks} from '../tools/check-release-evidence.mjs'

test('release checklist cannot substitute simulations, old commits, or unfinished checks',()=>{
  const version='2.4.1',commit='a'.repeat(40),candidate={version,commit}
  const checks=Object.fromEntries(Object.entries(releaseChecks).map(([key,kind])=>[key,{kind,commit,status:'pass',proof:'run:case1'}]))
  assert.deepEqual(releaseBlockers({...candidate,checks},candidate),[])
  assert.deepEqual(releaseBlockers({...candidate,checks},{version:'2.4.2',commit}),['candidate-mismatch'])
  assert.deepEqual(releaseBlockers({...candidate,checks:{...checks,
    uos:{...checks.uos,kind:'simulated'},windows:{...checks.windows,commit:'b'.repeat(40)},
    localTools:{...checks.localTools,status:'skip'},privacy:{...checks.privacy,proof:'sensitive local path'}
  }},candidate),['windows','uos','localTools','privacy'])
})
