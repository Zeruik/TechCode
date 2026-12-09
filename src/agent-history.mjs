// The interface addresses an agent by its role name, so the same role reads as
// one continuous agent across rounds and turns. The stored records stay scoped
// to the turn that produced them.
export const agentKey=(turn,worker)=>worker.name
export const activeAgent=w=>['queued','running','approval'].includes(w.status)
// Rows group by name so a role reads as one continuous agent across rounds and
// turns, while the underlying storage stays per turn. Each row keeps the newest
// round as `worker`/`turn` and exposes every round in `rounds`.
export function agentRows(chat){
  const groups=new Map()
  const turns=chat?.turns||[]
  for(let i=turns.length-1;i>=0;i--){
    const turn=turns[i]
    for(const w of turn.workers||[]){
      let g=groups.get(w.name)
      if(!g){
        g={name:w.name,avatar:w.avatar,key:w.name,rounds:[],latest:w,latestTurn:turn}
        groups.set(w.name,g)
      }
      // Within a turn, `past` holds earlier assignments; across turns the same
      // name continues the same role, so its rounds accumulate here.
      for(const r of [...(w.past||[]),w])g.rounds.push({turn,worker:w,round:r})
    }
  }
  const all=[...groups.values()]
  for(const g of all){
    g.rounds.sort((a,b)=>(a.round.start||0)-(b.round.start||0))
    const live=g.rounds.findLast(x=>activeAgent(x.round))
    const last=g.rounds.at(-1)
    if(live||last){g.latest=(live||last).round;g.latestTurn=(live||last).turn}
    g.avatar=g.latest.avatar??g.avatar
    g.active=!!live
    g.status=g.latest.status
    g.roundCount=g.rounds.length
    g.start=g.rounds[0]?.round.start
    // Backward-compatible fields for callers that read a single assignment.
    g.worker=g.latest;g.turn=g.latestTurn
  }
  const active=all.filter(g=>g.active),history=all.filter(g=>!g.active)
  return {active,history,total:all.length}
}
export function roundItems(turn,worker,round){
  const tools=turn.items.filter(i=>i.kind==='tool'&&i.worker===worker.name&&
    (i.round?i.round===round.round:round===worker))
  const byID=new Map(tools.map(t=>[t.id,t]))
  // Legacy agents have tool records and final replies, without streaming transcripts.
  const items=round.trace?round.trace.map(item=>item.kind==='tool'?byID.get(item.id):item).filter(Boolean):tools
  if(round.result&&!items.at(-1)?.content?.endsWith(round.result))
    items.push({kind:'text',id:'result',content:round.result})
  return items
}
