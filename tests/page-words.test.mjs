import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {pageWords,selectedExcerpt} from '../src/page-words.mjs'

function fixture(chunks,{wait=Promise.resolve(),page=2,timeout=1000}={}){
  const events=[],result=Promise.withResolvers(),results=[]
  const pdf={numPages:3,async getPage(index){
    events.push(index)
    await wait
    return {
      streamTextContent(){
        events.push('stream')
        return {getReader(){return {async read(){
          if(!chunks.length)return {done:true}
          return {value:{items:await chunks.shift()}}
        },async cancel(){events.push('cancel')},releaseLock(){events.push('release')}}}}
      },
      cleanup(){events.push('free')}
    }
  }}
  const cancel=pageWords({pdf,page,finish:value=>{results.push(value);result.resolve(value)},timeout})
  return {events,cancel,promise:result.promise,results}
}

test('read one page on demand, retaining Chinese, spaces and original line endings across stream chunks',async()=>{
  const f=fixture([[{str:'第'},{str:'二页',hasEOL:true}],[{str:'Note '},{str:'42'},{str:'\u0000'}]])
  assert.deepEqual(await f.promise,{text:'第二页\nNote 42'})
  await flush()
  assert.deepEqual(f.events,[2,'stream','cancel','release','free'])
  assert.equal(f.results.length,1)
})

test('an unreadable page, image-only page or oversized text cannot fall back to another page or a partial excerpt',async()=>{
  for(const [items,error] of [
    [[{str:'   '}],'empty'],[[{str:'\t\n'}],'empty'],
    [[{str:'a'.repeat(60001)}],'long'],[[{str:'data'},{str:5}],'failed']
  ]){
    const f=fixture([items])
    assert.deepEqual(await f.promise,{error})
    assert.deepEqual(f.events.filter(Number.isInteger),[2])
  }
  for(const page of [4,0,1.1]){
    const f=fixture([],{page})
    assert.deepEqual(await f.promise,{error:'failed'})
    assert.deepEqual(f.events,[])
  }
})

test('leaving the page cancels a pending read and late data cannot enter the next page',async()=>{
  for(const opening of [true,false]){
    const waiting=Promise.withResolvers()
    const f=fixture([waiting.promise],{wait:opening?waiting.promise:undefined})
    await flush()
    f.cancel()
    f.cancel()
    waiting.resolve([{str:'old result'}])
    await flush()
    assert.deepEqual(f.results,[])
    assert.deepEqual(f.events,opening?[2,'free']:[2,'stream','cancel','release','free'])
  }
})

test('a timeout yields one error even if the worker later supplies text',async()=>{
  const waiting=Promise.withResolvers()
  const f=fixture([waiting.promise],{timeout:15})
  assert.deepEqual(await f.promise,{error:'failed'})
  waiting.resolve([{str:'late'}])
  await flush()
  assert.deepEqual(f.results,[{error:'failed'}])
  assert.equal(f.events.at(-1),'free')
})

test('excerpt requires a single non-collapsed selection with both endpoints in the displayed document',()=>{
  const node={},other={},root={contains:n=>n===node}
  let reads=0
  const data=(start,end,extras)=>({getRangeAt:()=>({startContainer:start,endContainer:end}),rangeCount:1,
    toString:()=>{reads++;return 'excerpt'},...extras})
  for(const selection of [data(node,other),data(other,node),data(node,node,{rangeCount:2}),data(node,node,{isCollapsed:true}),null]){
    assert.equal(selectedExcerpt(root,selection),'')
  }
  assert.equal(reads,0)
  assert.equal(selectedExcerpt(root,data(node,node)),'excerpt')
})
