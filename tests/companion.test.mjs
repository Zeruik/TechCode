import test from 'node:test'
import assert from 'node:assert/strict'
import {catBounds,quickBounds,petOptions,scope,matches,brief,quickPool} from '../src/companion-state.mjs'

test('pet and quick chat stay inside work areas, including left-hand and disconnected displays',()=>{
  for(const [x,y,width,height] of [[-1920,-80,1920,1040],[0,0,1366,728],[1300,200,720,1280],[32,40,404,496]]){
    const area={x,y,width,height}
    for(const size of ['small','normal','large']){
      for(const point of [null,{x:-4444,y:-777},{x:11111,y:8888},{x,y},{x:x+width/2,y:y+height/2}]){
        const cat=catBounds(area,point,size),quick=quickBounds(area,cat)
        for(const b of [cat,quick]){
          assert(b.x>=x&&b.y>=y&&b.x+b.width<=x+width&&b.y+b.height<=y+height)
        }
        if(width>=1024)assert(quick.x+quick.width<=cat.x||cat.x+cat.width<=quick.x)
      }
    }
  }
  assert.equal(petOptions({size:'bad',position:{x:8,y:NaN}}).size,'normal')
  assert.equal(petOptions({position:{x:8}}).position,null)
})
const state={chat:'abc',provider:'deepseek',models:{deepseek:'deepseek-flash'},project:'D:\\example',mode:'review',
  engine:'1',saved:{deepseek:'stored'},dir:'SECRET_PROFILE_DIR',extraRoots:['SECRET_SKILLS'],
  history:[{title:'SECRET_HISTORY'}],pool:[{id:'other',title:'SECRET_ANOTHER_CHAT',status:'approval'}],pending:[{summary:'SECRET_COMMAND'}],
  current:{session:'SECRET_SESSION',turns:Array.from({length:10},(_,i)=>({id:String(i),status:'done',prompt:'ask',files:['SECRET_FILE'],
    items:[{kind:'tool',tool:'Read',text:'SECRET_OUTPUT',summary:'SECRET_ARGS',patch:'SECRET_PATCH'},{kind:'text',content:'reply'}]}))}}
test('the companion receives only recent messages and approval targets, no tool payloads or unrelated data',()=>{
  const s=brief(state)
  assert(!JSON.stringify(s).includes('SECRET_'))
  assert(s.more&&s.turns.length===8&&s.turns[0].id==='2')
  assert.equal(s.pool.target,'other')
  assert.equal(quickPool([...state.pool,{id:'abc',status:'approval'}],'abc').target,'abc')
  assert.equal(s.turns[0].reply,'reply')
})
test('both senders bind to the displayed project, conversation, turn, model and permissions',()=>{
  const a=scope(state)
  assert(matches(a,{...a,prompt:'Hi'}))
  for(const prop of ['chat','project','provider','model','mode','effort','last'])assert(!matches(a,{...a,[prop]:'stale'}))
})
