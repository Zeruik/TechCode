const nameOrder=(a,b)=>a<b?-1:a>b?1:0
export const byTime=(a,b)=>(b.updated||0)-(a.updated||0)||nameOrder(a.id,b.id)
export const chatGroup=c=>c.standalone?(c.pinned?'pin':'loose'):'chat:'+c.project
export const pathGroup=(prefs,p)=>prefs.pins?.[p]?'pinnedProjects':'projects'

// New items appear before manually ordered items. Dates never break a manual
// ordering when an old conversation receives another message.
export function sidebarLists(prefs,history){
  const groups=new Map(),latest=new Map()
  function add(key,item){
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(item)
  }
  for(const c of history){
    if(c.archived)continue
    add(chatGroup(c),c)
    if(!c.standalone)latest.set(c.project,Math.max(c.updated||0,latest.get(c.project)||0))
  }
  for(const p of prefs.projects)add(pathGroup(prefs,p),{id:p,updated:latest.get(p)})
  for(const [key,items] of groups){
    const ranks=new Map((prefs.sideManual?prefs.sideOrder?.[key]||[]:[]).map((id,i)=>[id,i]))
    items.sort((a,b)=>(ranks.get(a.id)??-1)-(ranks.get(b.id)??-1)||byTime(a,b))
  }
  return groups
}
export function reorder(prefs,history,{group,id,target,after}){
  const groups=sidebarLists(prefs,history)
  const ids=groups.get(group)?.map(r=>r.id)
  if(id===target||!ids?.includes(id)||!ids.includes(target))throw Error('只能在同一分组内排序。')
  ids.splice(ids.indexOf(id),1)
  ids.splice(ids.indexOf(target)+(after?1:0),0,id)
  return {sideManual:true,sideOrder:{...prefs.sideOrder,[group]:ids}}
}
