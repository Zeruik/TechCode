import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {paintPage} from '../src/page-frame.mjs'

function fixture(){
  const shown=[],render=Promise.withResolvers(),source=Promise.withResolvers(),trace=[]
  const sheet={
    getViewport:({scale})=>({width:300*scale,height:360*scale}),
    render:()=>{
      trace.push('render')
      return {promise:render.promise,cancel(){trace.push('cancel')}}
    },
    cleanup(){trace.push('released')}
  }
  const canvas={width:0,height:0,style:{}}
  const start=patch=>paintPage({canvas,pdf:{getPage:n=>{trace.push(n);return source.promise}},width:428,zoom:1,ratio:2,page:2,
    finish:value=>shown.push(value),...patch})
  return {start,source,shown,sheet,trace,render,canvas}
}
test('a late page cannot appear under another number, including cancellation after lookup',async()=>{
  for(const late of [false,true]){
    const {source,trace,render,canvas,sheet,start,shown}=fixture()
    const dispose=start()
    if(late){source.resolve(sheet);await flush();assert.equal(canvas.width,600)}
    dispose()
    dispose()
    source.resolve(sheet)
    render.resolve()
    await flush()
    assert.deepEqual(trace,late?[2,'render','cancel','released']:[2,'released'])
    assert.deepEqual(shown,[])
    assert.equal(canvas.width,0)
  }
})
test('a bad middle page is terminal for its frame only, including retry and return',async()=>{
  for(const result of ['lookup','render','ok']){
    const {source,trace,render,canvas,sheet,start,shown}=fixture()
    const dispose=start({page:result==='ok'?1:2})
    if(result==='lookup')source.reject(Error('bad page'))
    else{source.resolve(sheet);if(result==='render')render.reject(Error('broken stream'));else render.resolve()}
    await flush()
    assert.deepEqual(shown,[result==='ok'])
    assert.equal(trace[0],result==='ok'?1:2)
    assert.equal(canvas.width,result==='ok'?600:0)
    dispose()
    assert.equal(canvas.width,0)
    assert.equal(canvas.height,0)
  }
})
test('a hung render fails once, releases the bitmap and ignores delayed completion',async()=>{
  const {source,render,canvas,sheet,start,shown,trace}=fixture()
  const ended=Promise.withResolvers()
  const dispose=start({timeout:12,finish:value=>{shown.push(value);ended.resolve()}})
  source.resolve(sheet)
  await ended.promise
  assert.equal(canvas.width,0)
  render.resolve();await flush()
  dispose()
  assert.deepEqual(trace,[2,'render','cancel','released'])
  assert.deepEqual(shown,[false])
})
test('raster limits apply to high DPI and an invalid viewport never allocates a canvas',async()=>{
  for(const bad of [false,true]){
    const {canvas,start,shown,sheet,source,render}=fixture()
    if(bad)sheet.getViewport=()=>({width:0,height:Infinity})
    const dispose=start({ratio:8,zoom:2})
    source.resolve(sheet);render.resolve()
    await flush()
    assert.deepEqual(shown,[!bad])
    assert.equal(canvas.height,bad?0:3400)
    dispose()
  }
})
