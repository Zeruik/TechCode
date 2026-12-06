// Identity is scoped to a lead turn. Reassignment keeps that agent's earlier
// rounds, while identical names from unrelated turns are separate records.
export const agentKey=(turn,worker)=>turn.id+'/'+worker.name
export const activeAgent=w=>['queued','running','approval'].includes(w.status)
export function agentRows(chat){
  const active=[],history=[]
  const turns=chat?.turns||[]
  for(let i=turns.length-1;i>=0;i--){
    const turn=turns[i]
    for(const w of turn.workers||[]){
      const list=activeAgent(w)?active:history
      list.push({turn,worker:w,key:agentKey(turn,w)})
    }
  }
  return {active,history,total:active.length+history.length}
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
