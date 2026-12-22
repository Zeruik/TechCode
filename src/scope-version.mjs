import {createHash,randomUUID} from 'node:crypto'

// Model calls from a phone or timer leave the desktop selection untouched.
// Bind a decision to both the desktop configuration and the effective caller.
// Track every committed transition, even if the UI polls after a switch back.
// This metadata never enters the chat, project index payload or model context.
const indexed=new WeakMap()
const timerOptions=new WeakMap()
export const indexedTimerOptions=row=>timerOptions.get(row)
function identity(o){
  return o&&[o.model,o.effort,o.mode,o.access,o.localService?.url,o.localService?.kind,
    !!o.localService?.chatOnly,
    o.relay,o.companion,o.mobileWorkMode,o.phoneAccess,!!o.phoneTrusted,!!o.chatOnly]
}
function hash(c){
  const last=c?.turns?.at(-1)
  return createHash('sha256').update(JSON.stringify([c?.provider,c?.archived===true,
    identity(c?.options||last),identity(last)])).digest('hex')
}
export function indexScope(previous,row,chat){
  const {mode,access,fullGrant}=chat.options||{}
  timerOptions.set(row,chat.options?{mode,access,fullGrant}:undefined)
  const prior=indexed.get(previous),value=hash(chat)
  indexed.set(row,prior?.value===value?prior:{value,version:randomUUID()})
}
export function scopeVersion(store,chat){
  const prior=indexed.get(store.history.get(chat?.id))
  return [prior?.version,hash(chat)]
}
