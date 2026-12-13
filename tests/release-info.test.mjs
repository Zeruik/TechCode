import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {version} from '../src/team.mjs'
import {highlightsVersion,needsHighlights} from '../src/release-info.mjs'
test('Update highlights describe the installed release, independent of feeds and server reachability',()=>{
  assert.equal(JSON.parse(fs.readFileSync('package.json')).version,version)
  assert.equal(highlightsVersion,version)
  assert(fs.readFileSync('tools/desktop.iss','utf8').includes('AppVersion='+version))
  assert(needsHighlights())
  assert(needsHighlights('2.8.5'))
  assert(!needsHighlights('9900.0.0'))
  assert(!needsHighlights(version))
  assert(!needsHighlights('2.9.1','99.99.99'))
})
