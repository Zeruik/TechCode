import {modelStep} from './gateway.mjs'
import {effortFor,validateModel} from './providers.mjs'
import {invalid,logicExpression,logicSystem} from './logic-local.mjs'

export async function proposeApi(config,problem,signal,{key,request}){
  const {provider,models,relay}=config,model=models?.[provider]
  validateModel(provider,model)
  if(provider==='local')throw Error(invalid)
  const {list}=effortFor(config),effort=['auto','low','medium','enabled'].find(x=>list.includes(x))||list[0]
  // The controller supplies only the fixed function, synthetic cases and a short
  // issue description. This request has no files, chat history or executable tools.
  const parts=await modelStep({model,system:logicSystem,tools:[],max_tokens:768,
    messages:[{role:'user',content:[{type:'text',text:JSON.stringify(problem)}]}]},
    {provider,key,model,effort,relay,request,signal,reasoning:new Map(),usage:()=>{}},()=>{})
  signal.throwIfAborted()
  if(!Array.isArray(parts)||!parts.length||parts.some(p=>p.type!=='text'))throw Error(invalid)
  return logicExpression(parts.map(p=>p.text).join(''))
}
