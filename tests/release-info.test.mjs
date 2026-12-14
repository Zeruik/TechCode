import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {version} from '../src/team.mjs'
import {languages,setLocale,tr} from '../src/i18n.mjs'
import {localize} from '../tools/localize.mjs'
import {highlightsVersion,needsHighlights} from '../src/release-info.mjs'
test('Update highlights describe the installed release, independent of feeds and server reachability',()=>{
  assert.equal(JSON.parse(fs.readFileSync('package.json')).version,version)
  assert.equal(highlightsVersion,version)
  const lock=JSON.parse(fs.readFileSync('package-lock.json'))
  assert.equal(lock.version,version)
  assert.equal(lock.packages[''].version,version)
  const script=fs.readFileSync('tools/desktop.iss','utf8').split(/\r?\n/)
  assert(script.includes('AppVersion='+version))
  assert(script.includes('AppVerName=TechCode '+version))
  assert(script.includes('OutputBaseFilename=TechCode-'+version+'-x64-Setup'))
  assert(needsHighlights())
  assert(needsHighlights('2.8.5'))
  assert(needsHighlights('2.9.3'),'the update after 2.9.3 must use numeric version ordering')
  assert(needsHighlights('2.10.1'),'the previous desktop patch must see these highlights')
  assert(!needsHighlights('9900.0.0'))
  assert(!needsHighlights(version))
  assert(!needsHighlights('2.9.1','99.99.99'))
})

test('Offline release notes explain the new pairing check, phone conversation and documents in every locale',t=>{
  const keys=new Set()
  localize(fs.readFileSync('src/whats-new.jsx','utf8'),'whats-new.jsx',{collect:(k,visible)=>{if(visible)keys.add(k)}})
  const zh=[...keys].join(' ')
  for(const feature of ['扫码','配对名','4 位码','5 分钟','专用对话','排队','交接','联网','Word','Excel','PDF','指定页码'])assert(zh.includes(feature),feature)
  t.after(()=>setLocale())
  for(const [id] of languages){
    setLocale(id)
    const text=[...keys].map(k=>tr(k)).join(' ')
    if(id!=='zh-CN')for(const k of keys)assert.notEqual(tr(k),k,id+' '+k)
    for(const term of ['4','5','PDF','Word','Excel','2.11.0'])assert(text.includes(term),id+' '+term)
  }
})
