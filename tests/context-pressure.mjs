import {estimate,limitLoop} from '../src/context.mjs'
import {localMenu} from '../src/local-menu.mjs'
import {randomBytes} from 'node:crypto'
import {pathToFileURL} from 'node:url'

export function sample(protect,key='17ac',mode='auto'){
  const prompt='读取最后一次 Read 的结果。仅输出任务编号和回执编号，中间空格分隔。如果任一编号缺失，只回答 UNKNOWN。不要再调用工具。'
  const c={provider:'local',prompt,window:{size:4096}}
  const system='准确复述指定编号。'
  const declarations=Array.from({length:10},(_,i)=>({name:i?'Aux'+i:'Read',description:i?'Synthetic reference for other tasks. '.repeat(7):'读取数据',
    input_schema:{type:'object',properties:{page:{type:'integer'}},required:['page']}}))
  const request={role:'user',content:[{type:'text',text:prompt}]}
  const messages=[request],expected=['T'+key,'R'+key.split('').reverse().join('')]
  const initial=localMenu(c,declarations,messages,system)
  let unread
  for(let page=1;page<=7;page++){
    const id='call'+page
    messages.push({role:'assistant',content:[{type:'tool_use',id,name:'Read',input:{page}}]})
    const padding='background '.repeat(125)
    unread=[{type:'tool_result',tool_use_id:id,content:page<7?'archive '.repeat(97):padding+'\n任务编号 '+expected[0]+' 回执编号 '+expected[1]+'\n'+padding}]
    messages.push({role:'user',content:unread})
  }
  messages.push({role:'user',content:[{type:'text',text:'只列这两个编号。'}]})
  const tools=(mode==='auto'?localMenu(c,declarations,messages,system):initial)?.tools||declarations
  const budget=limitLoop(messages,c.window,estimate(system)+estimate(tools),true,{request,reasoning:new Map(),unread:protect?unread:null})
  return {budget,expected,messages,tools,system,visible:expected.every(x=>JSON.stringify(messages).includes(x))}
}

// Explicit local benchmark only. Never run inference in the default test suite.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const model='qwen3.5:4b'
  async function local(path,body){
    const r=await fetch('http://127.0.0.1:11434/api/'+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(90000),headers:{'content-type':'application/json'},body:JSON.stringify(body)})
    if(!r.ok)throw Error('Local Ollama '+r.status)
    return r.json()
  }
  const live=process.argv[2]==='--ollama'
  if(live){
    const ps=await fetch('http://127.0.0.1:11434/api/ps',{redirect:'error',signal:AbortSignal.timeout(5000)})
    if(!ps.ok||(await ps.json()).models.length)throw Error('Benchmark needs an idle local runner')
    const spec=await local('show',{model})
    if(spec.remote_model||spec.remote_host||!spec.capabilities?.includes('tools'))throw Error('Local tool model required')
  }
  for(let i=0;i<4;i++){
    const key=randomBytes(3).toString('hex')
    for(const variant of i%2?['B','A']:['A','B']){
      const start=performance.now()
      const {budget,expected,messages,tools,system,visible}=sample(variant==='B',key,variant==='A'?'initial':'auto')
      const info={i,variant,...budget,visible,tools:tools.length}
      if(live){
        const wire=messages.map(({role,content})=>{
          const block=content[0]
          if(block.type==='tool_result')return {role:'tool',tool_name:'Read',content:block.content}
          if(block.type==='tool_use')return {role,content:'',tool_calls:[{function:{name:block.name,arguments:block.input}}]}
          return {role,content:content.map(b=>b.text).join('\n')}
        })
        const r=await local('chat',{model,stream:false,think:false,keep_alive:'30s',options:{num_ctx:4096,num_predict:64,temperature:0,seed:17},
          messages:[{role:'system',content:system},...wire],
          tools:tools.map(({name,description,input_schema})=>({type:'function',function:{name,description,parameters:input_schema}}))})
        Object.assign(info,{pass:r.done&&r.message.content.trim()===expected.join(' ')&&!r.message.tool_calls?.length,
          tokens:r.prompt_eval_count,out:r.eval_count,loadMs:Math.round(r.load_duration/1e6),ms:Math.round(performance.now()-start)})
      }
      console.log(JSON.stringify(info))
    }
  }
}
