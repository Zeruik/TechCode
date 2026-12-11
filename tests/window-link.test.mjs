import test from 'node:test'
import assert from 'node:assert/strict'
import {Computer,command,stopKey} from '../src/desktop.mjs'
import {execute} from '../src/actions.mjs'

const scope={chat:null,project:'mock',model:'test-model',provider:'local',mode:'review',access:'full'}
async function prepare(auto=true,multi=false){
  const ops=[],cancel=[],shortcuts=new Map()
  const helper={run:async args=>{
    ops.push(args)
    if(args.op==='list')return [{id:'own',process:process.pid},{id:'fake',label:'sample',app:'test'},...(multi?[{id:'second',label:'other',app:'reference',monitor:'DISPLAY2'}]:[])]
    if(args.op==='see')return {width:20,height:80,jpeg:'/9j/mock'}
    return true
  },stop:()=>ops.push('stop')}
  const control=new Computer({register:(key,cb)=>{shortcuts.set(key,cb);return true},unregister:key=>shortcuts.delete(key)},
    ()=>{},id=>cancel.push(id),()=>helper)
  const rows=await control.list()
  assert.equal(rows.length,multi?2:1)
  await control.select({id:'fake',ids:multi?['fake','second']:undefined,auto},scope,()=>true)
  const token=control.state().computerActive.token
  assert.throws(()=>control.verify(token,{...scope,chat:'other'}))
  assert.throws(()=>control.verify(token,scope,true))
  control.attach(control.verify(token,scope),{id:'chat',turns:[{id:'turn'}]})
  assert.throws(()=>control.verify(token,scope))
  const c={mode:'review',model:scope.model,provider:scope.provider,id:'turn',chatId:'chat',allowFull:()=>true,signal:new AbortController().signal}
  return {ops,control,c,shortcuts,cancel}
}
test('computer actions contain only bounded window-local arguments',()=>{
  for(const bad of [{op:'choose'},{op:'type',text:'bad\ntext'},{op:'key',key:'Win+R'},{op:'key',key:['Enter']},
    {op:'key',key:'constructor'},{op:'click',x:12.1,y:0},{op:'wheel',x:0,y:0,direction:'left'}])
    assert.throws(()=>command(bad))
  assert.deepEqual(command({op:'click',x:750,y:420,coordinates:'normalized1000'},{width:600,height:280}),{op:'click',x:449,y:117})
  assert.throws(()=>command({op:'click',x:1001,y:0,coordinates:'normalized1000'},{width:600,height:280}))
  assert.deepEqual(command({op:'click',x:2,y:5,target:'other'}),{op:'click',x:2,y:5})
})
test('only the armed lead and current turn can request a frame or control the fixture',async()=>{
  const {c,control,ops,shortcuts,cancel}=await prepare()
  try{
    for(const patch of [{worker:{}},{timer:true},{plan:true},{mode:'read'},{chatId:'another'},{id:'new'},{model:'other'},{provider:'other'}])
      await assert.rejects(execute({...c,computer:control,...patch},{name:'Computer',input:{op:'see'}}))
    assert.equal(ops.length,2)
    const click={op:'click',x:2,y:2},see={op:'see'}
    const auto=(_s,_patch,a)=>assert.equal(a,true)
    await assert.rejects(control.control(c,click,auto))
    assert.equal((await control.control(c,see,auto)).jpeg,'/9j/mock')
    await assert.rejects(control.control(c,{...click,x:20},auto))
    await control.control(c,click,auto)
    await assert.rejects(control.control(c,click,auto))
    await assert.rejects(control.control(c,see,()=>shortcuts.get(stopKey)()))
    assert.equal(ops.at(-1),'stop')
    assert.equal(shortcuts.size,0)
    assert.deepEqual(cancel,['chat'])
  }finally{control.stop()}
})
test('full access alone never grants permission to see the selected window',async()=>{
  const {control,ops,c}=await prepare(false)
  try{
    await assert.rejects(control.control(c,{op:'see'},(_s,_p,a)=>{assert.equal(a,false);throw Error('no')}),/no/)
    assert.ok(!control.link&&!ops.some(x=>x.op==='see'))
  }finally{control.stop()}
})

test('overview and window changes require a new target-specific frame before input',async()=>{
  const {control,c,ops}=await prepare(true,true)
  const ask=()=>true
  try{
    await control.control(c,{op:'see',window:0},ask)
    await assert.rejects(control.control(c,{op:'click',x:1,y:1},ask))
    await control.control(c,{op:'see',window:2},ask)
    await assert.rejects(control.control(c,{op:'click',x:1,y:1,window:1},ask))
    await assert.rejects(control.control(c,{op:'see',window:3},ask))
    await control.control(c,{op:'move',x:1,y:1,window:2},ask)
    assert.deepEqual(ops.at(-1),{op:'move',x:1,y:1})
  }finally{control.stop()}
})
