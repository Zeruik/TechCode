import test from 'node:test'
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {Computer} from '../src/desktop.mjs'
import {playAnswer} from '../src/voice-playback.mjs'
import {readAloud} from '../src/voice-local.mjs'

const times=values=>{
  const sorted=values.slice().sort((a,b)=>a-b)
  return {n:values.length,p50Ms:sorted[49],p95Ms:sorted[94]}
}

test('100 races at the controller boundary, no command crosses revocation',async t=>{
  const latency=[],keys=new Map(),inputs=[]
  for(let i=0;i<100;i++){
    const turn='r'+i
    const scope={model:'fixture',provider:'local',chat:'a',mode:'review',access:'ask'}
    const c={...scope,id:turn,chatId:scope.chat,signal:new AbortController().signal}
    let held,stopped=false
    const helper={async run(cmd){
      if(cmd.op==='list')return [{id:'fixture',app:'test',label:'Form'}]
      if(cmd.op==='arm')return true
      if(cmd.op==='inspect')return {foreground:true,controls:[{ref:1,name:'Confirm',role:'button',enabled:true}]}
      inputs.push(cmd.op)
      throw Error('unexpected command')
    },stop(){stopped=true}}
    const host=new Computer({register(k,f){keys.set(k,f);return true},unregister:k=>keys.delete(k)},()=>{},()=>{},()=>helper)
    await host.list()
    await host.select({id:'fixture',guide:false,minutes:1},scope,()=>true)
    host.attach(host.link,{id:c.chatId,turns:[{id:turn}]})
    await host.control(c,{op:'inspect'},async()=>{})
    const pending=host.control(c,{op:'activate',ref:1},()=>new Promise(resolve=>held=resolve))
    const release=keys.get('Escape')
    if(i%2)held()
    const start=performance.now()
    if(i%3===0)release()
    else if(i%3===1)keys.get('Ctrl+Alt+F8')()
    else host.stop(true)
    assert.ok(stopped&&!host.link&&!keys.size)
    latency.push(performance.now()-start)
    if(!(i%2))held()
    await assert.rejects(pending)
    assert.equal(inputs.length,0)
  }
  t.diagnostic(JSON.stringify({simulatedStop:times(latency),submitted:inputs.length}))
})

test('100 simulated interruptions ignore late audio events, including the current chunk',async t=>{
  const latency=[]
  for(let i=0;i<100;i++){
    const turn={controller:new AbortController()},heard=[],queue=[]
    let stopTime
    const synth=Object.assign(new EventTarget(),{
      getVoices:()=>[{localService:true,lang:'zh-CN'}],
      speak:u=>queue.push(u),cancel:()=>stopTime=performance.now()
    })
    const pending=playAnswer('开头。后半句。','zh',turn,(v,l,o)=>readAloud(v,l,o,synth,()=>({})),end=>heard.push(end))
    const start=performance.now()
    turn.controller.abort()
    queue[0].onend()
    await assert.rejects(pending)
    assert.ok(stopTime>=start)
    latency.push(stopTime-start)
    assert.deepEqual(heard,[])
    assert.equal(queue.length,1)
  }
  t.diagnostic(JSON.stringify({simulatedCancel:times(latency)}))
})
