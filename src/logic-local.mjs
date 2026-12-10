import {localName} from './repair-local.mjs'
import {localRequest} from './local-transport.mjs'
import {sensitive} from './extensions.mjs'

export const offline='请启动本机 Ollama 并选择已下载的模型。'
export const invalid='模型没有返回可测试的代码。'
const remote=m=>!m||m.remote||m.remote_model||m.remote_host||m.cloud
const local=m=>!remote(m)&&!remote(m.details)&&m.details.format==='gguf'

// There is no configurable URL, proxy, key, tool, chat history or file loader here.
async function request(op,signal,data){
  try{
    const stream=await localRequest({kind:'ollama',url:'http://127.0.0.1:11434'},op,signal,data)
    let size=0
    const chunks=[]
    for await(const b of stream){
      if((size+=b.length)>(op==='chat'?16384:2097152))throw Error(offline)
      chunks.push(b)
    }
    return JSON.parse(Buffer.concat(chunks).toString())
  }catch{signal.throwIfAborted();throw Error(offline)}
}
export async function logicModels(signal=AbortSignal.timeout(3500),call=request){
  const tags=await call('list',signal)
  if(!Array.isArray(tags?.models)||tags.models.length>4000)throw Error(offline)
  const names=new Map()
  for(const m of tags.models){
    const name=localName({models:{local:m?.name}})
    if(!name||sensitive(name)||/embed|rerank/i.test(name))continue
    names.set(name,!names.has(name)&&local(m)&&(!m.model||m.model===name)&&Number.isSafeInteger(m.size)&&
      m.size>=32*1024*1024&&/^(sha256:)?[0-9a-f]{64}$/i.test(m.digest))
  }
  return [...names].filter(([,ok])=>ok).map(([name])=>name)
}
export const logicSystem=[
  'You fix a JavaScript return expression. The string arguments are already declared. Output only the expression after return, in JSON {"expression":"..."}. Example: {"expression":"value.trim().toLowerCase() === other"}.',
  'Do not declare or assign anything. No functions, new variables, return keyword, globals (String etc.), arrays, regex, comments, loops or imports.',
  'Use chained methods (trim, normalize, toLowerCase, startsWith, endsWith, includes, indexOf, slice, split, join, replaceAll with strings). Use === !== && || ! and condition ? result : fallback. Split words may use .every(word => ...) or .some(word => ...).',
  'Fix every failing input. Generalize. Preserve the current expression for other inputs.'
].join(' ')
const schema={type:'object',properties:{expression:{type:'string'}},required:['expression'],additionalProperties:false}
export async function propose(model,problem,signal,call=request){
  if(!(await logicModels(signal,call)).includes(model))throw Error(offline)
  const info=await call('show',signal,{model})
  if(!local(info)||!info.model_info||info.capabilities&&!info.capabilities.includes('completion'))throw Error(offline)
  signal.throwIfAborted()
  const reply=await call('chat',signal,{model,stream:false,think:false,format:schema,
    options:{temperature:0,num_ctx:4096,num_predict:720},
    messages:[{role:'system',content:logicSystem},{role:'user',content:JSON.stringify(problem)}]})
  signal.throwIfAborted()
  const m=reply?.message
  if(remote(reply)||reply.error||reply.done!==true||m?.role!=='assistant'||m.tool_calls?.length||
    typeof m.content!=='string'||m.content.length>4000)throw Error(invalid)
  return logicExpression(m.content)
}
export function logicExpression(text){
  if(typeof text!=='string'||text.length>4000)throw Error(invalid)
  let doc
  try{doc=JSON.parse(text)}catch{throw Error(invalid)}
  if(!doc||Object.keys(doc).length!==1||typeof doc.expression!=='string'||sensitive(doc.expression))throw Error(invalid)
  // Some small models include the closing brace of the enclosing function.
  // Strip one lone wrapper terminator before parsing; never strip statements.
  let expression=doc.expression.trim().replace(/^return\s+/,'')
  if(/^[^{}]+}$/.test(expression))expression=expression.slice(0,-1).trimEnd()
  return '  return '+expression
}
