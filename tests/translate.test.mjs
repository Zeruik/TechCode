import test from 'node:test'
import assert from 'node:assert/strict'
import {OfflineReader,publicPage,publicIP,orderedModels} from '../src/translate.mjs'
const local={name:'qwen2.5:3b',size:2000000000,details:{format:'gguf'}},list={models:[local]}
const sample={lang:'en',lines:['Open a directory.']},signal=()=>AbortSignal.timeout(4000)
const reply=s=>({done:true,message:{role:'assistant',content:JSON.stringify({lines:[s]})}})
function fixture(chat,show,verify){
  return new OfflineReader(async(op,sig,body)=>{
    if(op==='list')return list
    if(op==='show')return show
    assert(!('tools' in body)&&body.think===false)
    assert.equal(body.model,local.name)
    return chat(body.messages[1].content)
  },verify)
}
test('Local reading blocks private destinations, accounts, queries and non-public networks',()=>{
  assert(publicPage('https://guide.example.org/read#section-two'))
  for(const u of ['https://example.org/login','https://guide.example.org?name=private','https://127.0.0.1/','http://localhost/','https://mail.example.org/','https://dev.local/'])assert(!publicPage(u))
  assert(publicIP('93.184.216.34'));assert(publicIP('2606:4700:4700::1111'))
  for(const n of ['127.0.0.1','100.64.0.7','169.254.169.254','172.20.0.2','192.168.1.1','10.0.0.1','::1','::ffff:7f00:1','fe80::1','fd01::1','garbage'])assert(!publicIP(n))
})
test('Ollama must show local model weights. Cloud aliases and missing blobs cannot receive text',async()=>{
  assert.deepEqual(orderedModels({models:[...list.models,{...local,name:'alias:cloud'},{...local,remote_host:'remote'}]}),[local.name])
  for(const meta of [{remote_model:'remote'},{details:local.details,capabilities:['completion'],modelfile:'FROM not-a-file'}]){
    const t=fixture(()=>assert.fail('chat called'),meta)
    await assert.rejects(t.translate(sample,'zh-CN','',signal()),/unavailable/)
  }
})
test('Reading cache distinguishes languages, never includes credential-like paragraphs and never permits tools',async()=>{
  let count=0
  const t=fixture(body=>{assert.equal(body,JSON.stringify(sample.lines));count++;return reply('打开目录')},{},()=>true)
  const page={...sample,lines:[...sample.lines,'sk-'+'z'.repeat(40)]}
  assert.deepEqual((await t.translate(page,'zh-CN','',signal())).lines,['打开目录'])
  await t.translate(sample,'zh-CN','',signal());assert.equal(count,1)
  await t.translate(sample,'ja','',signal());assert.equal(count,2)
  await assert.rejects(t.translate(sample,'en','',signal()),/same/)
  await assert.rejects(t.translate(sample,'ru','',signal()),/failed/)
  await assert.rejects(t.translate(sample,'zh-CN','does-not-exist',signal()),/unavailable/)
  assert.equal(t.cache.size,2)
})
test('Incomplete, active, wrong-script or cancelled output is discarded',async()=>{
  for(const data of [reply('<b>打开</b>'),reply('No translation'),reply(''),{...reply('打开'),done:false},
    {done:true,message:{role:'assistant',tool_calls:[{}],content:'{}'}}]){
    const t=fixture(()=>data,{},()=>true)
    await assert.rejects(t.translate(sample,'zh-CN','',signal()),/failed/)
    assert.equal(t.cache.size,0)
  }
  const ctl=new AbortController(),t=fixture(()=>{ctl.abort();return reply('打开')},{},()=>true)
  await assert.rejects(t.translate(sample,'zh-CN','',ctl.signal))
  assert.equal(t.cache.size,0)
})
