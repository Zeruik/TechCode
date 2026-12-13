import test from 'node:test'
import assert from 'node:assert/strict'
import {bytes,endpoint,hex,random} from '../companion/channel.mjs'
import {TaskPort} from '../src/task-port.mjs'
import {digest} from '../src/task-ledger.mjs'

function pair(){
  const pc=endpoint(),mobile=endpoint(),room=random()
  return {pc,mobile,room,host:pc.connect(mobile.pub,room,'host'),phone:mobile.connect(pc.pub,room,'phone')}
}

test('Identical requests get fresh nonces, including opposite directions and a reset counter',()=>{
  const {pc,mobile,room,host,phone}=pair()
  const nonces=new Set(),payload={request:'fixture',text:'重复发送的内容并不公开'}
  const first=phone.seal(payload)
  const inspect=packet=>{
    const nonce=hex(packet.subarray(32,56))
    assert.match(nonce,/^[0-9a-f]{48}$/)
    assert(!nonces.has(nonce))
    nonces.add(nonce)
  }
  inspect(first)
  assert.deepEqual(host.open(first),payload)
  for(let i=0;i<24;i++){
    const p=phone.seal(payload),h=host.seal(payload)
    inspect(p);inspect(h)
    assert.deepEqual(host.open(p),payload)
    assert.deepEqual(phone.open(h),payload)
  }
  // Same keys, room, side, sequence number and plaintext as the first frame.
  const repeated=mobile.connect(pc.pub,room,'phone').seal(payload)
  inspect(repeated)
  assert.notDeepEqual(repeated.subarray(56),first.subarray(56))
  assert.throws(()=>host.open(repeated))
})

test('Wrong recipient, substituted sender, changed header, ciphertext and malformed frames never consume a sequence number',()=>{
  const {host,phone,pc,mobile,room}=pair()
  const third=endpoint(),msg={op:'hello'},original=phone.seal(msg)
  const wrongRecipient=mobile.connect(third.pub,room,'phone').seal(msg)
  const substituted=third.connect(pc.pub,room,'phone').seal(msg)
  substituted.set(bytes(mobile.pub))
  const malformed=[wrongRecipient,substituted,original.subarray(0,20),original.subarray(0,55),
    original.subarray(0,72),original.subarray(0,-1),new Uint8Array([...original,0])]
  for(const offset of [0,31,32,55,56,71,72,original.length-1]){
    const corrupt=original.slice()
    corrupt[offset]^=1
    malformed.push(corrupt)
  }
  for(const packet of malformed)assert.throws(()=>host.open(packet))
  assert.deepEqual(host.open(original),msg)
  // A valid MAC does not waive the receive limit.
  const large=phone.seal({text:'w'.repeat(262144)})
  assert.throws(()=>host.open(large))
  assert.deepEqual(host.open(phone.seal({op:'still connected'})),{op:'still connected'})
})

test('Late delivery, wrong-room and wrong-direction traffic cannot advance a live receiver',()=>{
  const {host,phone,mobile,pc,room}=pair()
  const delayed=phone.seal({id:1}),current=phone.seal({id:2})
  assert.deepEqual(host.open(current),{id:2})
  assert.throws(()=>host.open(delayed))
  for(const sender of [mobile.connect(pc.pub,random(),'phone'),mobile.connect(pc.pub,room,'host')]){
    for(let i=1;i<=4;i++)sender.seal({id:i})
    assert.throws(()=>host.open(sender.seal({id:5})))
  }
  assert.deepEqual(host.open(phone.seal({id:3})),{id:3})
  assert.deepEqual(phone.open(host.seal({id:1})),{id:1})
})

test('Phone responses omit private fields before encryption and expose no chat text on the wire',()=>{
  const {host,phone}=pair()
  const root='local-only-path/project',device='paired',thread='thread-A'
  const prompt='仅限已配对设备查看的任务',answer='仅限已配对设备查看的回答'
  const turn={id:'turn-A',companion:device,status:'running',prompt:prompt+'\n密码: PRIVATE_prompt',
    error:'Authorization: Bearer PRIVATE_error',attachments:[{name:'PRIVATE_attachment'}],
    items:[{kind:'text',content:answer+'\nCookie=PRIVATE_answer'},
      {kind:'tool',tool:'Read',input:'PRIVATE_params',text:'PRIVATE_output',done:true}]}
  const chat={id:thread,project:root,title:'标题\napi_key=PRIVATE_title',provider:'local',turns:[turn],
    draft:'PRIVATE_draft',followups:[{id:'queued',text:'token: PRIVATE_queue'}]}
  const store={prefs:{projects:[root]},history:new Map([[thread,chat]]),get:()=>chat}
  const q={callId:'write',tool:'Write',summary:'notes.txt',patch:{before:null,after:'password: PRIVATE_patch'}}
  const jobs={get:()=>({chat,job:{requests:[q]}})}
  const port=new TaskPort({root,store,jobs,device,ledger:{id:'synthetic'},valid:()=>true,control:true})
  for(const op of ['thread.list','thread.history']){
    const response=port.handle({op,v:1,project:port.project,device,thread})
    const frame=host.seal(response)
    for(const marker of [prompt,answer,thread,'PRIVATE_',root])assert(!Buffer.from(frame).includes(marker))
    const received=phone.open(frame)
    assert.doesNotMatch(JSON.stringify(received),/PRIVATE_|local-only-path/)
    if(op==='thread.history'){
      assert(received.items[0].prompt.includes(prompt))
      assert(received.items[0].answer.includes(answer))
      assert.equal(received.approval,null)
      assert.equal(received.waiting,true)
    }else assert.equal(received.rows[0].id,thread)
  }
})

test('Quoted credential fields and multiline values stay off the phone even with a matching approval ticket',()=>{
  const root='demo',device='paired',thread='thread-B'
  const turn={id:'turn-B',companion:device,status:'running',items:[]}
  const chat={id:thread,project:root,provider:'local',turns:[turn]}
  const store={prefs:{projects:[root]},history:new Map([[thread,chat]])}
  const q={callId:'edit',tool:'Edit',summary:'report.md',patch:{before:'old',after:'new'}}
  let approvals=0
  const jobs={get:()=>({chat,job:{requests:[q]}}),activeRequest:()=>({question:q}),permission:()=>approvals++}
  const ledger={id:'fixture',once:(_device,_id,_args,fn)=>fn()}
  const port=new TaskPort({root,store,jobs,ledger,device,control:true,valid:()=>true})
  const call=(op,args={})=>port.handle({op,v:1,project:port.project,device,thread,...args})
  const approve=revision=>call('approval.respond',{turn:turn.id,revision,call:q.callId,yes:true,
    token:digest([turn.id,q.callId,q.tool,q.summary,q.patch,turn.access,turn.model])})
  const clean=call('thread.history')
  assert.equal(clean.approval.after,'new')
  approve(clean.revision)
  assert.equal(approvals,1)
  for(const value of [
    JSON.stringify({password:'PRIVATE_json'}),
    JSON.stringify({settings:{'X-Api-Key':'PRIVATE_key'}},null,2),
    JSON.stringify(JSON.stringify({Cookie:'PRIVATE_cookie'})),
    "'authorization':\n  'Bearer PRIVATE_auth'",
    '"client_secret": {\n  "value": "PRIVATE_nested"\n}',
    '密码：\n  PRIVATE_first\n  PRIVATE_second',
    'token: |\n  PRIVATE_line1\n  PRIVATE_line2',
    '-----BEGIN '+'PRIVATE KEY-----\nPRIVATE_keydata\n-----END '+'PRIVATE KEY-----'
  ]){
    turn.prompt='visible\n'+value
    turn.items=[{kind:'text',content:'context\n'+value}]
    for(const side of ['before','after']){
      q.patch={before:'old',after:'new',[side]:value}
      const history=call('thread.history')
      assert(history.items[0].prompt.includes('visible'))
      assert(history.items[0].answer.includes('context'))
      assert.doesNotMatch(JSON.stringify(history),/PRIVATE_/)
      assert.equal(history.approval,null)
      assert.throws(()=>approve(history.revision),/Stale or unavailable/)
    }
  }
  q.patch={before:'old',after:'new'}
  q.summary='token=PRIVATE_filename.md'
  const hiddenPath=call('thread.history')
  assert.equal(hiddenPath.approval,null)
  assert.throws(()=>approve(hiddenPath.revision),/Stale or unavailable/)
  assert.equal(approvals,1)
})
