import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,linkSync,rmSync,existsSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {logicModels,propose} from '../src/logic-local.mjs'
import {LogicRepairs,validateLogic} from '../src/logic-repairs.mjs'
import {compileLogic} from '../src/logic-compile.mjs'
import {evaluateLogic,logic,activateLogic} from '../src/logic-runtime.mjs'
import {points} from '../src/logic-points.mjs'
import {findIn} from '../src/workbench.mjs'
import {renderMarkdown} from '../src/markdown.mjs'

const width="return text.normalize('NFKC').toLowerCase().includes(query.normalize('NFKC').toLowerCase())"
const table="return text.includes(',') ? ',' : text.includes(';') ? ';' : ','"
const code="return label.toLowerCase() === 'language-ts' ? 'typescript' : label.toLowerCase()"
const query=(id='chats')=>({id,model:'qwen:fixture',samples:[points[id].demo]})
const approval=v=>({nonce:v.nonce,confirmed:true})
const signal=()=>AbortSignal.timeout(5000)
function fixture(t,extra={}){
  const dir=mkdtempSync(path.join(os.tmpdir(),'tc-logic-'))
  t.after(()=>{activateLogic([]);rmSync(dir,{recursive:true,force:true})})
  // Unit-test stub. The desktop suite exercises the real OS keystore.
  const protect={
    isAsyncEncryptionAvailable:async()=>true,getSelectedStorageBackend:()=> 'kwallet6',
    encryptStringAsync:async s=>Buffer.from(s),
    decryptStringAsync:async b=>({result:b.toString()})
  }
  return new LogicRepairs({dir,version:'2.1.0',protect,generate:async()=>width,...extra})
}

test('denies ambient authority even inside dead branches',()=>{
  for(const body of [
    'return globalThis','return window.desktop.call("updateInstall")','return fetch("/")',
    'return require("fs")','return import("node:fs")','return process.env','return this',
    'return text.constructor("return 1")()', 'return text["includes"](query)',
    'return text.constructor.prototype','return text.__proto__','return text?.length',
    'return true; if (false) return document','return true } function hidden() { return true',
    'text.x=1;return true','while(true){}','return /abc/.test(text)','return [...query]',
    'const text="";return true','return text.split(" ").some(a => query.split("").every(b=>true))',
    'return true /*hidden*/','return true\u202E','return "\\u202e"','return '.repeat(500)
  ])assert.throws(()=>compileLogic('chats',body),undefined,body)
  for(const id of ['__proto__','constructor','permissions','updater','vault','../main.mjs'])
    assert.throws(()=>compileLogic(id,width))
})

test('runs new algorithms as bounded data, with a shipped fallback',()=>{
  const body='const x=text.trim().toLowerCase(); if(query.length===0) return true; return query.toLowerCase().split(" ").every(word=>x.includes(word))'
  const {review,tree}=validateLogic('chats',body,[['paper report draft','draft paper',true]])
  assert(review.passed)
  assert.equal(evaluateLogic('chats',tree,['a','a b']),false)
  for(const args of [['x'.repeat(2049),'x'],['x',' '.repeat(70)]])
    assert.throws(()=>evaluateLogic('chats',tree,args))
  for(const bad of ['return "not boolean"','return text.normalize("nope").includes(query)',
    'return text.replaceAll("x","$&").includes(query)','return text.repeat(1000)'])
    assert.throws(()=>evaluateLogic('chats',compileLogic('chats',bad).tree,['x','x']))
  activateLogic([{id:'chats',tree}])
  assert.equal(logic('chats','x'.repeat(2050),'x'),true)
  activateLogic([])
})

test('generated code is live only after consent. Each scope rolls back independently',async t=>{
  const d=fixture(t)
  writeFileSync(path.join(d.dir,'Ｆｏｘ.txt'),'example')
  const files=()=>findIn(d.dir,{q:'fox'})
  assert.equal((await files()).length,0)
  const v=await d.preview(query('files'))
  assert.ok(v.passed&&v.original!==v.code)
  assert.equal((await files()).length,0)
  await d.apply(approval(v))
  assert.deepEqual(await files(),[{name:'Ｆｏｘ.txt'}])
  assert.equal(logic('chats','Ｆｏｘ','fox'),false)
  assert.equal(d.inspect('files').checks[0].after,true)
  await assert.rejects(d.apply(approval(v)))
  await assert.rejects(d.preview(query('files')))
  d.generate=async()=>code
  const snippet=String.fromCharCode(96).repeat(3)
  const md=()=>renderMarkdown(snippet+'language-ts\nconst a = 3\n'+snippet)
  assert(!md().includes('hljs-keyword'))
  await d.apply(approval(await d.preview(query('code'))))
  assert(md().includes('hljs-keyword'))
  d.generate=async()=>table
  await d.apply(approval(await d.preview(query('table'))))
  assert.equal(logic('table','title;date','csv'),';')
  assert.equal(logic('table','title;date','tsv'),'\t')
  await d.rollback({id:'files'})
  assert.equal((await files()).length,0)
  assert.equal(logic('table','title;date','csv'),';')
})

test('ineligible, private and non-reproducing cases never reach inference',async t=>{
  let calls=0
  const d=fixture(t,{generate:async()=>{calls++;return width}})
  for(const patch of [{id:'vault'},{id:'__proto__'},{samples:[]},{samples:[['a','a',true]]},
     {description:'sk-'+'y'.repeat(45)}, {samples:[['D:\\Private\\app','x',true]]},
     {id:'code',samples:[['html','<script>']]},{id:'table',samples:[['x;y','tsv',';']]}])
    await assert.rejects(d.preview({...query(),...patch}))
  assert.equal(calls,0)
  assert(!existsSync(d.file))
  d.generate=async()=>'return true'
  const failed=await d.preview(query())
  assert(!failed.nonce&&!failed.passed)
  await assert.rejects(d.apply(approval(failed)))
  d.generate=async()=>'return eval(text)'
  await assert.rejects(d.preview(query()))
  assert(!existsSync(d.file))
})

test('rejects unauthorized, changed, expired, canceled and superseded approvals',async t=>{
  const d=fixture(t)
  for(const patch of [{confirmed:false},{body:'return true'},{nonce:'guess'}]){
    const preview=await d.preview(query())
    await assert.rejects(d.apply({...approval(preview),...patch}))
  }
  let v=await d.preview(query())
  d.pending.expires=0
  await assert.rejects(d.apply(approval(v)))
  v=await d.preview(query());d.cancel()
  await assert.rejects(d.apply(approval(v)))
  let resolve
  d.generate=()=>new Promise(r=>{resolve=r})
  const pending=d.preview(query())
  d.generate=async()=>width
  v=await d.preview(query('files'))
  resolve(width)
  await assert.rejects(pending)
  await d.apply(approval(v))
  assert.deepEqual(d.state().rows.map(x=>x.id),['files'])
})

test('keystore failure, malformed content, upgrade and downgrade fail closed',async t=>{
  const d=fixture(t)
  const open=async(version=d.version)=>{
    activateLogic([])
    const next=new LogicRepairs({...d,version})
    await next.restore()
    return next
  }
  d.protect.isAsyncEncryptionAvailable=async()=>false
  await assert.rejects(d.apply(approval(await d.preview(query()))))
  assert(!existsSync(d.file))
  d.protect.isAsyncEncryptionAvailable=async()=>true
  await d.apply(approval(await d.preview(query())))
  const original=readFileSync(d.file,'utf8')
  assert.equal((await open()).active.size,1)
  const blob=JSON.parse(original)
  const doc=JSON.parse(Buffer.from(blob.cipher,'base64'))
  doc.patches[0].body='return globalThis'
  blob.cipher=Buffer.from(JSON.stringify(doc)).toString('base64')
  writeFileSync(d.file,JSON.stringify(blob))
  assert.equal((await open()).active.size,0)
  writeFileSync(d.file,original)
  assert.equal((await open('2.1.1')).active.size,0)
  assert.equal((await open()).active.size,0)
  writeFileSync(d.file,original)
  const other=path.join(d.dir,'other')
  linkSync(d.file,other)
  assert.equal((await open()).active.size,0)
  assert.equal(readFileSync(other,'utf8'),original)
})

test('only downloaded local GGUF models may receive synthetic examples',async()=>{
  const model={name:'qwen:4b',digest:'a'.repeat(64),size:2**30,details:{format:'gguf'}}
  for(const change of [{name:'x:cloud'},{name:'https://bad.test'},{cloud:true},{remote_host:'server'},
    {size:100},{digest:''},{model:'other'},{details:{format:'gguf',remote_model:'other'}}])
    assert.deepEqual(await logicModels(signal(),()=>({models:[{...model,...change}]})),[])
  assert.deepEqual(await logicModels(signal(),()=>({models:[model,model]})),[])
  const ops=[]
  await assert.rejects(propose(model.name,{},signal(),async(op)=>{
    ops.push(op)
    if(op==='list')return {models:[model]}
    return {...model,model_info:{},remote_host:'server'}
  }))
  assert.deepEqual(ops,['list','show'])
})
