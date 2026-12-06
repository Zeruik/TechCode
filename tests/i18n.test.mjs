import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import strings from '../src/strings.json' with {type:'json'}
import {languages,language,setLocale,tr} from '../src/i18n.mjs'
import {localize} from '../tools/localize.mjs'

test('offline catalog covers compiled UI text and preserves template fields',()=>{
  const ids=languages.map(([id])=>id)
  assert.equal(new Set(ids).size,10)
  const fields=s=>(s.match(/\{\w+\}/g)||[]).sort()
  for(const [key,values] of Object.entries(strings)){
    assert.equal(values.length,ids.length-1,key)
    for(const v of values){
      assert.equal(typeof v,'string')
      assert(v.trim(),key)
      assert.deepEqual(fields(v),fields(key),key)
      assert(!/[\u202a-\u202e\u2066-\u2069]/.test(v))
    }
  }
  for(const file of fs.readdirSync('src').filter(n=>n.endsWith('.jsx')||n==='main.mjs'||n==='companion.mjs')){
    localize(fs.readFileSync('src/'+file,'utf8'),file,{collect:(k,visible)=>{
      if(visible)assert(Object.hasOwn(strings,k),file+' missing '+k)
    }})
  }
})
test('language changes affect UI literals without rewriting chat, form values or code',()=>{
  const source='<button title="设置" value="设置" onClick={()=>send("设置")}>{c.title}{c.prompt}{side==="设置"?"打开":"关闭"}</button>'
  const out=localize(source,'app.jsx')
  assert(out.includes('title={__t("设置")}'))
  assert(out.includes('value="设置" onClick={()=>send("设置")}>{c.title}{c.prompt}{side==="设置"'))
  setLocale('en')
  assert.equal(tr('设置'),'Settings')
  assert.equal(tr('  设置 '),'  Settings ')
  assert.equal(tr('关闭','reasoning'),'Off')
  assert.equal(tr('xy设置zy'),'xy设置zy')
  setLocale('bad')
  assert.equal(language(),'en')
  setLocale('zh-CN')
  assert.equal(tr('设置'),'设置')
})
