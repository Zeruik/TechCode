// Display-only receipt. The source tag comes from the allowlisted retrieval
// path in this version, never by parsing a model's reply or a remote prompt.
export function directLookup(turn){
  if(!turn?.companion||turn.chatOnly!==true||turn.chatSearch!==true||turn.requests||
    turn.error||turn.status!=='done'||!Array.isArray(turn.items))return
  const tools=turn.items.filter(i=>i.kind==='tool')
  const item=tools[0]
  if(tools.length===1&&item.tool==='Search'&&item.done&&!item.failed&&!item.denied&&
    ['Open-Meteo','Open-Meteo + Bing'].includes(item.directSource))return item.directSource
}
