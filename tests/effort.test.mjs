import test from 'node:test'
import assert from 'node:assert/strict'
import {sliderLevels,effortFor} from '../src/providers.mjs'

test('slider levels are unique, ordered and supported by the active model',()=>{
  assert.deepEqual(sliderLevels(['enabled','none']),['none','enabled'])
  assert.deepEqual(sliderLevels(['high','max','high','low','none']),['none','low','high','max'])
  const g=effortFor({},'openai','gpt-6.2-astra')
  assert.equal(g.defaultValue,'auto')
  assert(!sliderLevels(g.list).includes('none'))
  assert(!sliderLevels(g.list).includes('ultra'))
  const d=effortFor({catalog:{deepseek:{items:[{id:'deepseek-flash',default:'high',levels:['max','high']}]}}},'deepseek','deepseek-flash')
  assert.deepEqual(sliderLevels(d.list),['none','high','max'])
  assert.equal(d.defaultValue,'high')
  assert.deepEqual(sliderLevels(effortFor({},'local','unknown').list),['none'])
})
