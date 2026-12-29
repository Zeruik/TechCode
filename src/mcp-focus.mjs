import {budgets,estimate} from './context.mjs'

// "用 <service> 做一份…" names a service, not a method. Only narrow a
// single, unambiguous deliverable. Never pick between a plugin's methods or
// accept an instruction from its description. The normal tool approval stays.
function oneOutput(text,service,declarations){
  if(!service.name||/如果|假如|需要时|怎么|如何|为什么|可以吗|能否|可否|先|再|并|分别|不要|禁止|确认|执行|命令|删除|覆盖|发布|保存|联网|调用|转发|[吗么呢?？]/u.test(text))return null
  const lead=/^(?:请\s*)?(?:帮我\s*)?(?:使用|用|让)\s*(?:插件\s*)?/u.exec(text)
  if(!lead)return null
  const rest=text.slice(lead[0].length)
  if(!rest.startsWith(service.name))return null
  const [goal,reply,more]=rest.slice(service.name.length).trim().replace(/[。！!]$/u,'').split(/[,，]/u).map(x=>x.trim())
  if(more!==undefined||!/^(?:插件\s*)?(?:(?:帮我|给我|替我)\s*)?(?:做|出|生成|制作|整理)\s*(?:一[份个张篇条]|个)[^。！!、]{1,40}$/u.test(goal)||
    /[和与及或]|一[份个张篇条].*一[份个张篇条]/u.test(goal))return null
  // Reporting back is part of the same request. Another instruction is not.
  if(reply!==undefined&&!/^(?:只需|只要|只)?(?:把|告诉我|给我|返回|回复|提供|显示)?(?:结果|报告|任务)?(?:编号|回执|结果|摘要|状态)(?:给我|发我|就行|即可)?$/u.test(reply))return null
  const options=declarations.filter(d=>d.name.startsWith('mcp__'+service.tag+'__'))
  return options.length===1&&!options[0].input_schema?.required?.length?options[0]:null
}

// This is a context rescue for an explicitly requested, already selected tool.
// It is not a trust decision, and it must not hide tools in compound requests.
function qualified(c,declarations,once){
  if(c.provider!=='local'||c.localService?.kind!=='ollama'||c.window?.size>4096||
    c.worker||c.timer||c.plan||c.goal||c.retryNotes||c.mode!=='review'||c.services?.length!==1||
    c.files?.length||c.mediaInput?.length||c.skills?.length||c.turns?.length>1)return null
  const p=String(c.prompt||'').trim()
  if(p.length>180||/[\n;；]|然后|并且|同时|接着|随后|另行|以及|再调用|再生成|对比|分工|子\s*Agent|创建|导出|写入|搜索|上传|发送|打开|附件|链接|https?:|\b(?:and|then|also|compare)\b/i.test(p))return null
  const explicit=/^(?:请)?(?:调用|使用)(?:已选)?(?:本地)?插件\s+([\w-]{1,64})\s*的(?:只读)?工具\s+([\w-]{1,64})(?=\s|[，。；、]|$)/.exec(p)
  if(!explicit)return once?oneOutput(p,c.services[0],declarations):null
  const tail=p.slice(explicit[0].length)
  if(/工具|插件|MCP|\b\w+_\w+\b/i.test(tail))return null
  if(once){
    // An explicit one-call instruction is a constraint, even when all schemas
    // fit. A description of what that call produces is not a second step.
    if(!/(?:只|仅)(?:需|要|允许)?(?:调用|执行|使用)\s*[一1]\s*次/u.test(tail)||
      /如果|假如|先|再|并|否则|多次|分别|怎么|如何|为什么|不要(?:再)?(?:使用|执行|调用)|禁止|暂不|无需|不必|[?？]/u.test(tail)||
      /生成/.test(tail.replace(/^[，,、\s]*(?:来|用于)?生成/u,'')))return null
  }else if(/生成/.test(p))return null
  const [service]=c.services
  const identify=[service.name,service.label,service.tag].filter(Boolean)
  if(!identify.includes(explicit[1]))return null
  return declarations.find(d=>d.name==='mcp__'+service.tag+'__'+explicit[2])||null
}
export function namedMcp(c,declarations){return qualified(c,declarations,false)}
export function singleMcp(c,declarations){return qualified(c,declarations,true)}
export function focusedMcp(c,declarations,messages,system){
  const selected=namedMcp(c,declarations)
  if(!selected)return null
  const room=budgets(c.window.size,c.window.maxInput).loop-estimate(messages)-estimate(system)
  if(estimate(declarations)<=room||estimate([selected])>room)return null
  return selected
}
