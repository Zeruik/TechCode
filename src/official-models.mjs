// Desk reference data, not a promise of access. Never synthesize a returned
// account model, reroute a request, or infer a proxy's behavior from its name.
export const catalogDate='2026-12-15'
export const officialDocs=Object.freeze({
  openai:'https://developers.openai.com/api/docs/models',
  deepseek:'https://api-docs.deepseek.com/quick_start/pricing',
  glm:'https://docs.bigmodel.cn/cn/guide/start/model-overview',
  kimi:'https://platform.kimi.com/docs/models',
  minimax:'https://platform.minimax.io/docs/api-reference/text-anthropic-api',
  mimo:'https://mimo.mi.com/docs/quick-start/model',
  anthropic:'https://platform.claude.com/docs/en/about-claude/models/overview',
  grok:'https://docs.x.ai/developers/models'
})
const compact=['low','high','max'],long=['low','medium','high','xhigh','max']
const tier=(names,levels,size,vision=true)=>Object.fromEntries(names.map(id=>[id,{levels,size,vision,tools:true}]))
const docs={
  openai:{
    ...tier(['gpt-6.3-astra','gpt-6.2-sol','gpt-6.2-astra'],long,1050000),
    ...tier(['gpt-6.1-terra','gpt-6-luna'],['none',...long],1050000),
    ...tier(['gpt-5.4-mini'],['none',...long.slice(0,-1)],400000)
  },
  deepseek:{...tier(['deepseek-flash'],['none',...compact],1048576),
    ...tier(['deepseek-v4-pro'],['none',...compact],1048576,false)},
  glm:{...tier(['glm-5.4','glm-5.3-flash','glm-5.3-flashx'],compact,1000000),
    ...tier(['glm-5.3'],compact,1000000,false)},
  kimi:tier(['kimi-k3.1-pro','kimi-k3.1-pro-highspeed','kimi-k3'],compact,1000000),
  minimax:tier(['MiniMax-M4','MiniMax-M4-Highspeed','MiniMax-M3.1-Flash'],long,1000000),
  mimo:tier(['mimo-v2.6-pro','mimo-v2.6-flash','mimo-v2.6-pro-ultraspeed'],['none','enabled'],1000000),
  anthropic:tier(['claude-opus-5-5','claude-sonnet-5-5','claude-haiku-5-5','claude-fable-5-2'],long,1000000),
  grok:tier(['grok-4.7','grok-4.6'],long.slice(0,-1),500000)
}
const former={
  deepseek:{'deepseek-v4-flash':'deepseek-flash','deepseek-v4-flash-vision-exp':'deepseek-flash'},
  kimi:{'kimi-k2.6':'restricted','kimi-k2.7-code':'restricted','kimi-k2.7-code-highspeed':'restricted',
    'kimi-k2.5':'retired','moonshot-v1-8k':'retired','moonshot-v1-32k':'retired','moonshot-v1-128k':'retired','moonshot-v1-auto':'retired'},
  mimo:{'mimo-v2.5':'retired','mimo-v2.5-pro':'retired'}
}
export const directDefaults=id=>Object.hasOwn(docs,id)?Object.keys(docs[id]):[]
export function officialModel(provider,id){
  if(!Object.hasOwn(docs,provider)||!id)return null
  const old=Object.hasOwn(former,provider)&&Object.hasOwn(former[provider],id)&&former[provider][id]
  if(old==='deepseek-flash')return {...docs.deepseek[old],stage:'alias',to:old}
  if(old)return {stage:old}
  const key=id.replace(/-\d{4}-\d{2}-\d{2}$/,'')
  if(Object.hasOwn(docs[provider],key))return {...docs[provider][key],stage:'stable'}
  return {stage:/(?:^|[-.])(preview|experimental|exp|beta|alpha)(?:$|[-.])/i.test(id)?'preview':'unknown'}
}
export function groupedModels(s,id,rows){
  if(!Object.hasOwn(docs,id))return [{section:'',items:rows}]
  const freq=new Map()
  for(const r of (s.history||[]).filter(c=>c.provider===id).slice(0,30))
    if(r.lastModel)freq.set(r.lastModel,(freq.get(r.lastModel)||0)+1)
  const groups={recent:[],stable:[],unknown:[],preview:[],alias:[],restricted:[],retired:[]}
  for(const r of rows){
    const stage=officialModel(id,r.id)?.stage||'unknown'
    const active=r.id===s.models[id]
    const recent=(active||freq.get(r.id)>1)&&['stable','unknown'].includes(stage)
    if(recent&&active)groups.recent.unshift(r)
    else groups[recent?'recent':stage].push(r)
  }
  return Object.entries(groups).filter(([,items])=>items.length).map(([section,items])=>({section,items}))
}
