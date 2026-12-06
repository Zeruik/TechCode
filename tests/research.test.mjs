import test from 'node:test'
import assert from 'node:assert/strict'
import {research,searchResults,importTarget} from '../src/research.mjs'
import {safeSuggestion} from '../src/suggestions.mjs'
import {createHash} from 'node:crypto'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
test('Search uses public keywords and rejects challenges, executable links, paths and assistant-voiced suggestions',async()=>{
  assert.deepEqual(searchResults('<a class="result__a" href="javascript:click()">try</a><p>verify</p>'),[])
  assert.deepEqual(searchResults('<rss><item><title>Demo</title><link>https://example.org</link></item></rss>'),[['Demo','https://example.org/']])
  for(const query of ['/home/me/test','C:/test','example@domain.test','13600000000'])
    await assert.rejects(research({mode:'review'},'Search',{query}),/关键词/)
  for(const s of ['你可以测试一下','用户想要优化界面','要我帮你改吗？','Would you like to start?'])assert.equal(safeSuggestion(s),'')
  assert.equal(safeSuggestion('帮我试一下'),'帮我试一下')
})
test('Skill import requires pinned content, separate review and save, with no overwrite',async t=>{
  const url='https://raw.githubusercontent.com/example/templates/'+'a'.repeat(40)+'/sample/SKILL.md'
  for(const invalid of [url.replace('sample','..'),url.replace('https','http'),url.replace('a'.repeat(40),'main'),url+'?arg=1'])
    assert.throws(()=>importTarget(invalid))
  const skillRoot=fs.mkdtempSync(path.join(os.tmpdir(),'tc-import-'))
  t.after(()=>fs.rmSync(skillRoot,{recursive:true,force:true}))
  const body='---\nname: sample\ndescription: demonstration\n---\nSay Hello'
  const sha256=createHash('sha256').update(body).digest('hex')
  let approvals=0
  const c={mode:'review',skillRoot,step:1,imports:new Map(),signal:new AbortController().signal,request:async(link,options)=>{
    assert.equal(link,url);assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit')
    return new Response(body)
  }}
  const run=op=>research(c,'ImportExtension',{op,url,sha256,review:'Only greeting text'},()=>{approvals++})
  await assert.rejects(run('install'))
  assert((await run('preview')).endsWith(body))
  await assert.rejects(run('install'))
  c.step++
  await run('install')
  assert.equal(approvals,2)
  assert.equal(fs.readFileSync(path.join(skillRoot,'sample','SKILL.md'),'utf8'),body)
  await run('preview');c.step++
  await assert.rejects(run('install'),{code:'EEXIST'})
  c.mode='read';await assert.rejects(run('preview'))
})
