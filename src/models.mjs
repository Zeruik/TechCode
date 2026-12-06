import {providers,validateModel,cloudBase,cloudHeaders,failure,hasSecret} from './providers.mjs'
import {localItems,inspectModel} from './local-transport.mjs'
import {localPresets} from './local-profile.mjs'
export {localItems}
export const localURL=localPresets[0].url
export async function listLocal(service){return (await localItems(service)).map(x=>x.id)}
export async function verifyLocal(model,signal,service){return (await inspectModel(model,service,signal)).levels}
export function sortModels(id,items){
  const astra=m=>id==='openai'&&/^gpt-\d+(?:\.\d+)?-astra$/.test(m.id)
  const order=m=>providers[id].models.indexOf(m.id)
  return items.sort((a,b)=>Number(astra(b))-Number(astra(a))||
    (b.created||0)-(a.created||0)||((order(a)+1||100)-(order(b)+1||100))||b.id.localeCompare(a.id,'en',{numeric:true}))
}
export async function checkCloud(id,key,request,relay) {
  const url=cloudBase(id,relay)+'/models'+(id==='anthropic'?'?limit=1000':'')
  const headers=cloudHeaders(id,key)
  let res
  try { res=await request(url,{credentials:'omit',redirect:'error',headers,signal:AbortSignal.timeout(20000)}) }
  catch {throw Error('无法连接 '+providers[id].endpoint+'。请检查网络或系统代理。')}
  if(!res.ok) throw Error(failure(res.status))
  let data
  if(res.body){
    const chunks=[]
    let size=0
    for await(const x of res.body){
      if((size+=x.length)>8000000)throw Error('服务商返回的数据过大。')
      chunks.push(x)
    }
    try{data=JSON.parse(Buffer.concat(chunks).toString())}catch{throw Error('未收到模型列表，请检查网络。')}
  }else data=await res.json()
  if(!Array.isArray(data.data)) throw Error('未收到模型列表，请检查网络。')
  const seen=new Set()
  const result=data.data.slice(0,2000).filter(row=>{
    const m=row?.id
    if(seen.has(m))return false
    seen.add(m)
    try {validateModel(id,m);return !m.includes(key)&&!/audio|speech|asr|tts|embed|rerank|ocr|music|video|imagine|image|transcri|realtime|search|chat-latest|moderation|whisper|gpt-3|gpt-4$|gpt-4-turbo|vision-preview|babbage|davinci|live/i.test(m)}catch{return false}
  }).map(m=>{
    const name=String(m.name||m.display_name||''),context=m.context_window||m.context_length||m.max_input_tokens||m.max_context_length
    const created=Number(m.created)*1000||Date.parse(m.created_at)
    const vision=m.capabilities?.image_input?.supported??m.supports_image_in??m.capabilities?.vision
    const levels=['low','medium','high','xhigh','max'].filter(v=>m.effort?.supported_levels?.includes?.(v)||m.capabilities?.effort?.[v]?.supported===true)
    return {id:m.id,...(name&&!hasSecret(name)&&!name.includes(key)&&name.length<80?{name}:{}),
      ...(levels.length?{levels,default:levels.includes(m.effort?.default_level)?m.effort.default_level:undefined}:{}),
      ...(typeof vision==='boolean'?{vision}:{}),...(created>0&&created<Date.now()+86400000?{created}:{}),
      ...(Number.isSafeInteger(context)&&context>=4096&&context<=16777216?{context}:{})}
  })
  if(!result.length)throw Error('服务未列出可选模型，已保留上次列表。')
  return sortModels(id,result)
}
