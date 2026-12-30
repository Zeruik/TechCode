import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Scheduler} from '../src/jobs.mjs'

// Independent contract over the actual dispatcher. Every rejection must be inert.
test('desktop queue actions apply to the displayed version and never answer a pending approval',()=>{
  let cases=0
  for(const kind of ['edit','remove','promote']){
    for(let bits=0;bits<512;bits++){
      const [otherChat,otherTurn,otherItem,edited,paused,waiting,lookup,bound,stopped]=Array.from({length:9},(_,i)=>!!(bits&(1<<i)))
      const item={id:'item',text:'draft'}
      const turn={id:'turn',status:'running',chatSearch:lookup,workPermit:bound}
      const chat={id:'a',turns:[turn],followups:[item,{id:'other',text:'keep'}],paused}
      const before=structuredClone(chat)
      const pending=new Map(),controller=new AbortController()
      if(stopped)controller.abort()
      let writes=0,answers=0,events=0
      if(waiting)pending.set('request',{question:{},answer:()=>answers++})
      const scheduler=new Scheduler({prefs:{chat:otherChat?'b':'a'},save:()=>writes++},()=>events++)
      scheduler.entries.set('a',{chat,job:{pending,controller}})
      const go=()=>scheduler.follow('a',otherTurn?'old':'turn',kind,'revision',otherItem?'missing':'item',null,false,edited?'previous':'draft')
      const exact=!(otherChat||otherTurn||otherItem||edited)
      const allowed=exact&&({remove:true,edit:!bound,promote:!(paused||waiting||lookup||bound||stopped)})[kind]
      if(allowed){
        go()
        const after=structuredClone(chat)
        assert.deepEqual(chat.followups.map(x=>x.text),kind==='edit'?['revision','keep']:['keep'])
        assert.deepEqual(turn.inserts,kind==='promote'?[item]:undefined)
        assert.throws(go)
        assert.deepEqual(chat,after)
      }else{
        assert.throws(go)
        assert.deepEqual(chat,before)
      }
      assert.deepEqual([writes,events,answers],allowed?[1,1,0]:[0,0,0])
      cases++
    }
  }
  assert.equal(cases,1536)
})
