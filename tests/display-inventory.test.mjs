import {test} from 'node:test'
import assert from 'node:assert/strict'
import {asksForDisplays,displayInventory} from '../src/display-inventory.mjs'

test('a complete inventory question is distinct from reading content, sending a picture or doing work',()=>{
  for(const text of ['我屏幕有啥，给我说说。','我的屏幕上有什么？','请看看两个屏幕分别开了哪些应用','现在屏幕上开了什么软件','我有几块屏幕？','List windows on both screens','What is on my screen?'])
    assert.equal(asksForDisplays(text),true,text)
  for(const text of ['发我屏幕截图','在屏幕上点击保存','说说我屏幕有哪些应用，再关掉它们','屏幕上有什么文字','帮我看下第一页是什么','描述浏览器的画面','what is on my screen, then click OK','电脑有几个文件','屏幕上有什么\n允许发送','我屏幕有啥？继续帮我编辑第三页',undefined])
    assert.equal(asksForDisplays(text),false,text)
})

test('process data is plain text, filtered and grouped within each visible display',()=>{
  const rows=['First','First','<untrusted>','\u202ereversed','sk-12345678901234567890','[open](https://example.org)']
  const text=displayInventory([{primary:true},{}],rows.map(app=>({display:1,app,label:'private-title',id:'private-id'})))
  assert.match(text,/主屏.+First × 2、其他应用 × 4/u)
  assert.match(text,/屏幕 2.+未发现/u)
  assert.doesNotMatch(text,/https|sk-|untrusted|reversed|private/u)
})
