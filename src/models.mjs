import {providers, validateModel, validateKey, failure,hasSecret} from './providers.mjs'
import {localItems,inspectModel} from './local-transport.mjs'
import {localPresets} from './local-profile.mjs'
export {localItems}
export const localURL=localPresets[0].url
export async function listLocal(service){return (await localItems(service)).map(x=>x.id)}
export async function verifyLocal(model,signal,service){return (await inspectModel(model,service,signal)).levels}
export async function checkCloud(id,key,request) {
  validateKey(id,key)
  const url=id==='openai' ? 'https://api.openai.com/v1/models':'https://api.deepseek.com/models'
  let res
  try { res=await request(url,{credentials:'omit',redirect:'error',headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(20000)}) }
  catch {throw Error('无法连接 '+providers[id].endpoint+'。请检查网络或系统代理。')}
  if(!res.ok) throw Error(failure(res.status))
  const data=await res.json()
  if(!Array.isArray(data.data)) throw Error('未收到模型列表，请检查网络。')
  const result=data.data.slice(0,2000).filter(({id:m})=>{
    try {validateModel(id,m);return !/audio|tts|image|transcri|realtime|search|chat-latest|moderation|whisper|gpt-3|gpt-4$|gpt-4-turbo|instruct|vision-preview|babbage|davinci|live/i.test(m)}catch{return false}
  }).map(m=>{
    const name=String(m.name||m.display_name||'')
    const levels=m.effort?.supported_levels?.filter(v=>typeof v==='string'&&/^[a-z]{2,16}$/.test(v)&&v!=='none')
    return {id:m.id,...(name&&!hasSecret(name)&&name.length<80?{name}:{}),...(levels?.length?{levels,default:levels.includes(m.effort.default_level)?m.effort.default_level:undefined}:{}),
      ...(Number.isSafeInteger(m.context_window)?{context:m.context_window}:{})}
  })
  if(!result.length)throw Error('服务未列出可选模型，已保留上次列表。')
  const priority=m=>providers[id].models.includes(m)?providers[id].models.indexOf(m):10+Number(/-\d{4}-\d\d-\d\d/.test(m))
  return result.sort((a,b)=>priority(a.id)-priority(b.id)||b.id.localeCompare(a.id,undefined,{numeric:true}))
}
