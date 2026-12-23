// One visible inbox per authorized project. Independent conversations share
// the device inbox, never the contents of their underlying directories.
export function homeSlot(c){
  if(!Number.isSafeInteger(c?.phoneHome)||c.phoneHome<=0||c.archived)return
  return c.standalone?'standalone':'project:'+c.project
}
export function homeOrder(a,b){
  return b.phoneHome-a.phoneHome||(b.updated||0)-(a.updated||0)||a.id.localeCompare(b.id)
}
export function homeRows(history){
  const slots=new Map(),result=[]
  for(const c of history){
    const key=homeSlot(c)
    if(!key){result.push(c);continue}
    if(!slots.has(key))slots.set(key,[])
    slots.get(key).push(c)
  }
  for(const rows of slots.values()){
    rows.sort(homeOrder)
    const [latest,...older]=rows
    result.push(!older.length?latest:{...latest,older,unread:rows.some(c=>c.unread),
      updated:rows.reduce((at,c)=>Math.max(at,c.updated||0),0)})
  }
  return result
}
export function pickHome(history,allowed){
  let latest
  for(const c of history){
    if(!homeSlot(c)||!allowed(c))continue
    if(!latest||homeOrder(c,latest)<0)latest=c
  }
  return latest
}
