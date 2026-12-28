import {budgets,estimate} from './context.mjs'

// This is a context rescue for an explicitly requested, already selected tool.
// It is not a trust decision, and it must not hide tools in compound requests.
export function namedMcp(c,declarations){
  if(c.provider!=='local'||c.localService?.kind!=='ollama'||c.window?.size>4096||
    c.worker||c.timer||c.plan||c.goal||c.retryNotes||c.mode!=='review'||c.services?.length!==1||
    c.files?.length||c.mediaInput?.length||c.skills?.length||c.turns?.length>1)return null
  const p=String(c.prompt||'').trim()
  if(p.length>180||/[\n;；]|然后|并且|同时|接着|随后|另行|以及|再调用|再生成|对比|分工|子\s*Agent|创建|生成|导出|写入|搜索|上传|发送|打开|附件|链接|https?:|\b(?:and|then|also|compare)\b/i.test(p))return null
  const explicit=/^(?:请)?(?:调用|使用)(?:已选)?(?:本地)?插件\s+([\w-]{1,64})\s*的(?:只读)?工具\s+([\w-]{1,64})(?=\s|[，。；、]|$)/.exec(p)
  if(!explicit||/工具|插件|MCP|\b\w+_\w+\b/i.test(p.slice(explicit[0].length)))return null
  const [service]=c.services
  const identify=[service.name,service.label,service.tag].filter(Boolean)
  if(!identify.includes(explicit[1]))return null
  return declarations.find(d=>d.name==='mcp__'+service.tag+'__'+explicit[2])||null
}
export function focusedMcp(c,declarations,messages,system){
  const selected=namedMcp(c,declarations)
  if(!selected)return null
  const room=budgets(c.window.size,c.window.maxInput).loop-estimate(messages)-estimate(system)
  if(estimate(declarations)<=room||estimate([selected])>room)return null
  return selected
}
