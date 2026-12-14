import {createHash} from 'node:crypto'

// Only direct, interactive lead actions participate. The command is byte-exact.
// Both sides of a file diff are bound to the grant so changed contents require review.
export function grantKey(chat,turn,q){
  if(q.patch?.wordSections||q.wordRetry)return null
  if(!chat.id||!chat.provider||!turn.model||turn.mode!=='review'||turn.timer||turn.plan||q.linked&&(turn.goal||!q.roots?.length)||q.requestedBy||q.worker||q.round)return null
  if(typeof q.summary!=='string'||!q.summary)return null
  if(q.tool?.startsWith('mcp__')&&/^[a-f0-9]{64}$/.test(q.methodKey||'')&&turn.access==='full'&&chat.options?.access==='full'&&chat.options.fullGrant)
    return createHash('sha256').update(JSON.stringify([chat.id,chat.project,chat.provider,turn.model,turn.localService,turn.relay,chat.options.fullGrant,q.tool,q.methodKey])).digest('hex')
  if(q.tool==='Bash'||q.tool==='Search'){if(q.patch)return null}
  else if(!(q.tool==='CreateOffice'&&q.patch?.digest)&&!['Write','Edit'].includes(q.tool)||typeof q.patch?.after!=='string')return null
  const scope=[chat.id,chat.project,chat.provider,turn.model,turn.localService,q.tool,q.summary,q.patch?.before,q.patch?.after]
  if(q.linked)scope.push('linked',q.roots)
  if(q.patch?.digest)scope.push(q.patch.digest)
  if(turn.relay)scope.push(turn.relay)
  if(turn.access==='assist')scope.push('assist')
  return createHash('sha256').update(JSON.stringify(scope)).digest('hex')
}
export function rememberGrant(store,chat,turn,q,grant){
  const hash=grantKey(chat,turn,q),p=store.prefs
  if(!hash||p.chat!==chat.id||p.project!==chat.project||p.mode!=='review'||p.provider!==chat.provider||
    p.models[p.provider]!==turn.model||!['exact','full'].includes(grant))throw Error('无法记住此授权。')
  if(grant==='full'){
    if(q.methodKey||q.linked||q.tool==='Search')throw Error('无法记住此授权。')
    store.change({access:'full'})
    turn.access='full'
    store.rememberOptions(chat)
  }else{
    const saved=chat.grants||[]
    if(saved.length>=100)throw Error('请先移除部分已记住的授权。')
    chat.grants=[...saved.filter(x=>x.hash!==hash),{hash,assist:turn.access==='assist',tool:q.tool,summary:q.methodKey?q.tool:q.summary,turn:turn.id,call:q.callId}]
    store.save(chat)
  }
}
