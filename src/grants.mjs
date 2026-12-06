import {createHash} from 'node:crypto'

// Only direct, interactive lead actions participate. The command is byte-exact.
// Both sides of a file diff are bound to the grant so changed contents require review.
export function grantKey(chat,turn,q){
  if(turn.mode!=='review'||turn.timer||turn.plan||q.linked||q.requestedBy||q.worker||q.round)return null
  if(typeof q.summary!=='string'||!q.summary)return null
  if(q.tool==='Bash'){if(q.patch)return null}
  else if(!['Write','Edit'].includes(q.tool)||typeof q.patch?.after!=='string')return null
  const scope=[chat.id,chat.project,chat.provider,turn.model,turn.localService,q.tool,q.summary,q.patch?.before,q.patch?.after]
  if(turn.access==='assist')scope.push('assist')
  return createHash('sha256').update(JSON.stringify(scope)).digest('hex')
}
export function rememberGrant(store,chat,turn,q,grant){
  const hash=grantKey(chat,turn,q),p=store.prefs
  if(!hash||p.chat!==chat.id||p.project!==chat.project||p.mode!=='review'||p.provider!==chat.provider||
    p.models[p.provider]!==turn.model||!['exact','full'].includes(grant))throw Error('无法记住此授权。')
  if(grant==='full'){
    store.change({access:'full'})
    turn.access='full'
    store.rememberOptions(chat)
  }else{
    const saved=chat.grants||[]
    if(saved.length>=100)throw Error('请先移除部分已记住的授权。')
    chat.grants=[...saved.filter(x=>x.hash!==hash),{hash,assist:turn.access==='assist',tool:q.tool,summary:q.summary,turn:turn.id,call:q.callId}]
    store.save(chat)
  }
}
