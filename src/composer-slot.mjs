// Hold each desktop editor separately. An IPC receipt acknowledges one immutable
// snapshot, never whichever buffer happens to be focused when it arrives.
export const blankComposer=Object.freeze({draft:'',files:Object.freeze([]),chosen:Object.freeze([]),omitMemory:false})
export function fitsQueuedDraft(draft,text){
  return draft.length+(draft?1:0)+text.length<=64000
}
export function composerKey(s){
  return s?(s.chat||JSON.stringify([s.project,s.provider,s.provider==='relay'?s.relay:null])):null
}
export function composerFields(dispatch,key){
  const field=name=>value=>dispatch({key,name,value,type:'set',stamp:{}})
  return {D:field('draft'),C:field('chosen'),F:field('files'),hideTurn:field('omitMemory')}
}
export function consumeList(slots,key,sent,nextKey){
  const list=slots.get(key)
  if(!list)return slots
  const rest=list.filter(item=>!sent.includes(item))
  return replace(slots,key,rest.length?rest:null,nextKey)
}
function replace(slots,key,value,nextKey){
  if(!value&&!slots.has(key))return slots
  const result=new Map(slots)
  result.delete(key)
  if(value)result.set(nextKey&&!result.has(nextKey)?nextKey:key,value)
  return result
}
export function composerSlots(slots,event){
  const {key,type,name,value,sent,nextKey}=event
  if(!key)return slots
  const old=slots.get(key)||blankComposer
  let row
  switch(type){
    case 'set':{
      const changed=typeof value==='function'?value(old[name]):value
      if(Object.is(changed,old[name]))return slots
      row={...old,[name]:changed}
      // Re-typing the same text while a request is in flight is a new edit.
      if(name==='draft')row.stamp=event.stamp
      if(name==='omitMemory')row.privacyStamp=event.stamp
      break
    }
    case 'accepted':{
      if(old===blankComposer)return slots
      const same=old.stamp===sent.stamp
      row={...old,draft:same?'':old.draft,omitMemory:same&&old.privacyStamp===sent.privacyStamp?false:old.omitMemory,
        files:old.files.filter(item=>!sent.files.includes(item)),
        chosen:old.chosen.filter(item=>!sent.chosen.includes(item))}
      break
    }
    case 'move':row={...old,files:[],chosen:[]};break
    case 'drop':return replace(slots,key,null)
    default:return slots
  }
  return replace(slots,key,row.draft||row.files.length||row.chosen.length||row.omitMemory?row:null,nextKey)
}

// Restoring a past message must not discard an unrelated local or paired draft.
// When the composer is occupied, keep its selections and only append text.
export function recallMessage(entry,hasMedia,turn,same=true){
  const text=turn.prompt||''
  const occupied=!!(entry.draft||entry.files.length||entry.chosen.length||hasMedia)
  const original=entry.draft||''
  const value=occupied&&original&&original!==text?original+'\n'+text:text
  if(value.length>64000)return
  return {value,occupied,copyExtras:same&&!occupied,
    skipExtras:!!((!same||occupied)&&(turn.files?.length||turn.media?.length||turn.extensions?.length))}
}
