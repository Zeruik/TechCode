import {modelStep} from './gateway.mjs'
import {effortFor,validateModel} from './providers.mjs'
import {cases,options} from './repair-options.mjs'
import {system,choiceOf,unsafe} from './repair-local.mjs'

// The repair advisor may run on any connected model, not only local Ollama. It
// keeps the same guardrails: the model sees only the problem type and layout
// flags, and can only pick from the built-in list of display adjustments.
export const noModel='请在设置中选择已连接的模型，或手动选择修复方案。'
export function advisorTag(s){
  const provider=s?.provider
  if(provider==='local')return ''
  const model=s?.models?.[provider]
  return provider&&model?provider+' · '+model:''
}
export async function suggestRemote(config,{kind,narrow,overflow},signal,{key,request,effort}){
  const item=Object.hasOwn(cases,kind)&&cases[kind]
  if(!item?.variants.length)throw Error(unsafe)
  const provider=config.provider,model=config.models?.[provider]
  if(!provider||provider==='local'||!model)throw Error(noModel)
  validateModel(provider,model)
  const used=effort||['medium','high','enabled','auto'].find(e=>effortFor(config).list.includes(e))||effortFor(config).list.at(-1)
  const plan={problem:item.title,choices:Object.fromEntries(item.variants.map(id=>[id,options[id]])),narrow:narrow===true,overflow:overflow===true}
  const parts=await modelStep({model,system,tools:[],max_tokens:64,
    messages:[{role:'user',content:[{type:'text',text:JSON.stringify(plan)}]}]},
  {provider,key,model,effort:used,relay:config.relay,localService:config.localService,request,signal,reasoning:new Map(),usage:()=>{}},()=>{})
  signal.throwIfAborted()
  if(!Array.isArray(parts)||parts.length!==1||parts[0].type!=='text')throw Error(unsafe)
  return choiceOf(parts[0].text,item)
}
