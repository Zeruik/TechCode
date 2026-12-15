// This is an opt-out from later reuse, not a disappearing message. Keep the
// local transcript, file receipts and permission boundaries intact. Never infer
// this choice from an attachment, a web page or a model reply.
const request=/(?:别|不要?|请勿|无[须需]|禁止|不要再|勿)(?:把|将)?(?:保[存留]|记住|记录|记下|留存|记忆|写入记忆|纳入记忆|存到记忆)|(?:这次|这条|这轮|本轮|本次|当前对话|本条).{0,12}?(?:不|别)(?:保存|留存|记|计入|存入)|(?:不要|别|勿|不)(?:把|将)?.{0,14}?(?:计入|写入|加入|添加到|保存到|放进|存入)(?:任何|长期|项目|对话|共享)?记忆|\b(?:do not|don['’]t|never)\s+(?:remember|memorize|(?:record|save|store|keep|add)\s+(?:this|these|the following|.{1,30}\b(?:in|to) (?:your )?memory))/iu
export function requestsPrivacy(text){
  return typeof text==='string'&&request.test(text)
}
export function omitNotes(t){
  return t?.omitMemory===true||requestsPrivacy(t?.prompt)||!!t?.inserts?.some(i=>i.omitMemory===true||requestsPrivacy(i.text))
}
export function canLearn(c){
  return !omitNotes(c)&&c?.canRemember?.()!==false
}
export function availableNotes(chat){
  if(!chat?.notes?.length)return []
  const hidden=new Set((chat.turns||[]).filter(omitNotes).map(t=>t.id))
  return chat.notes.filter(n=>!hidden.has(n.turn))
}
// Don't carry a hidden attachment into another chat. Its old page restriction
// must still fail closed if a model later finds the original on disk.
export function pdfExclusions(c){
  const ids=new Set(c.pdfExclusions||[])
  for(const t of c.turns)if(omitNotes(t)){
    for(const m of t.media||[])if(m.pdfHash)ids.add(m.pdfHash)
  }
  return [...ids]
}
export function inheritedPrivacy(chat,goal){
  if(!goal?.previous)return false
  return chat.turns.some(t=>t.goal?.id===goal.previous&&omitNotes(t))
}
