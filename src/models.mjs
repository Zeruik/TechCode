import {existsSync} from 'node:fs'
import {providers, validateModel, validateKey, failure,hasSecret} from './providers.mjs'

export const localURL='http://127.0.0.1:11434'
const localOnly = item => item && item.details?.format==='gguf' && !item.remote_host && !item.remote_model && !/cloud/i.test(item.model || '')
const ollamaOpts = {redirect:'error',credentials:'omit'}
export async function listLocal() {
  return (await localItems()).map(x=>x.id)
}
export async function localItems(){
  const res=await fetch(localURL+'/api/tags',{...ollamaOpts,signal:AbortSignal.timeout(5000)})
  if (!res.ok) throw Error('无法读取本机 Ollama 模型列表。')
  const {models}=await res.json()
  return models.filter(x=>localOnly(x)&&x.size>1000000&&x.capabilities?.includes('tools'))
    .map(x=>({id:x.model,levels:x.capabilities.includes('thinking')?['none','enabled']:['none']}))
}
export async function verifyLocal(model, signal) {
  const names=await listLocal()
  if (!names.includes(model)) throw Error('在本机找不到这个支持工具调用的模型。请刷新列表。')
  const res=await fetch(localURL+'/api/show',{...ollamaOpts,method:'POST',body:JSON.stringify({model}),signal:AbortSignal.any([signal,AbortSignal.timeout(6000)])})
  const meta=await res.json()
  const files=meta.modelfile?.split('\n').filter(s=>/^FROM /i.test(s)).map(s=>s.slice(5).trim().replaceAll('"',''))
  if (!res.ok || !localOnly(meta) || !files?.length || files.some(f=>!/^[A-Z]:[\\/].*sha256-[a-f0-9]{64}$/i.test(f)||!existsSync(f))) throw Error('无法确认模型文件在本机，已停止连接。')
  const levels=meta.thinking?.values?.map(v=>v===true?'enabled':v===false?'none':v).filter(v=>typeof v==='string'&&/^[a-z]{2,16}$/.test(v))
  return levels?.length?levels:meta.capabilities?.includes('thinking')?['none','enabled']:['none']
}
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
