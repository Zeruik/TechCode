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
  assert(needsHighlights('2.11.0'))
  assert(needsHighlights('3.1.6'))
  assert(needsHighlights('3.1.7'),'the previous desktop patch must see these highlights')
  assert(!needsHighlights('9900.0.0'))
  assert(!needsHighlights(version))
  assert(!needsHighlights('2.9.1','99.99.99'))
})

test('Offline release notes explain file sizes, reconnection and the mobile composer in every locale',t=>{
  const keys=new Set()
  localize(fs.readFileSync('src/whats-new.jsx','utf8'),'whats-new.jsx',{collect:(k,visible)=>{if(visible)keys.add(k)}})
  const zh=[...keys].join(' ')
  for(const feature of ['换模型不另开聊天','定时任务与通知','需要时才用工具','连续听写','Skymouse · 跨屏定位','早先记录','意图锁','原稿保留','双端收发视频','本轮不计入记忆','从旧版升级','分块加密','原连接','不重复发送','输入框','更多','键盘','Word','Excel','PDF','指定页码'])assert(zh.includes(feature),feature)
  const source=fs.readFileSync('src/whats-new.jsx','utf8')
  const lock=source.indexOf('title="意图锁"')
  assert.ok(lock>=0&&lock<source.indexOf('<details className="releaseHistory">'))
  t.after(()=>setLocale())
  for(const [id] of languages){
    setLocale(id)
    const text=[...keys].map(k=>tr(k)).join(' ')
    if(id!=='zh-CN')for(const k of keys)assert.notEqual(tr(k),k,id+' '+k)
    for(const term of ['64','16','PDF','Word','Excel','2.11.1'])assert(text.includes(term),id+' '+term)
  }
})
