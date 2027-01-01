// A phone inbox is an address, not a permission or a provider. The desktop
// binding stays intact. Only the current turn can use a separately granted
// route. In particular, a text snapshot marked transferred is not a route.
import {omitNotes} from './turn-privacy.mjs'
import {safe} from './phone-policy.mjs'
import {completedRun} from './run-projection.mjs'
import {aboutAssistant,publicLookup} from './chat-lookup.mjs'

import {routeOf} from './phone-route.mjs'
export {homeProfile,routeOf,destinationMatches} from './phone-route.mjs'

const document=/(?:文件夹?|项目|目录|工作区|资料夹|文档|文稿|演示文稿|表格|幻灯片|定时任务|定时计划|日程|[A-Za-z0-9_\p{Script=Han}]\.(?:txt|md|csv|rst|docx?|xlsx?|pptx?|pdf|py|js|ts|html|json)\b|\b(?:folders?|projects?|files?|directory|workspace|schedules?|spreadsheet|word|pptx?|powerpoint|excel|docx?|xlsx?|pdf)\b)/iu
const request=/(?:读取|读一下|查看|查找|列出|找出|检查|打开|保存|存为|写入|新建|创建|建一|制作|生成|修改|改写|改一下|改为|帮我做|做个|做一|整理成|导出|另存|追加|分析|运行|测试|调试|翻译|列一下|有哪|写一|帮我写|写个|找一下|看看|里面|内容|清单|read|list|open|show|find|search|summari[sz]e|make|check|write|update|edit|create|save|append|generate|change)/iu
const frequency=/(?:每天|每日|每晚|每早|每周|每个?工作日|每天早上|定时|定期|提醒我|到点|every (?:day|morning|evening|week)|daily|schedule a|remind me)/iu
const follow=/^(?:再|请|把它|帮我)?(?:继续|接着|改成|另存|改为|追加|合并|把第|整理到|更新一下|接上次|resume|continue|append|save as)/iu

// A user can narrow an otherwise writable turn. A request to inspect an
// existing file is different from a request to explain files in general.
const inspectOnly=/(?:仅(?:限)?|只)(?:读(?:取)?|看|查(?:看|阅|找)|访问|浏览|列出|检查|分析|总结)|(?:别|不要|不得|禁止)(?:改|修|写|创建|保存|动文件)|\b(?:(?:only|just)\s+(?:read|look|check|view|inspect|list)|read[- ]only|(?:do not|don.t|without)\s+(?:write|change|modif\w*|edit)\b)/iu
const noFiles=/^(?:请|请你|麻烦)?(?:(?:别|不要|不用|禁止|无需|不许)(?:操作|查看|访问|读取|使用|动(?:电脑|应用|软件)|打开|读文件)|(?:只|仅(?:限)?)(?:聊天|告诉我|回答|讨论|解释|介绍))|^(?:please\s+)?(?:don.t|do not|never)\s+(?:use|read|open|access|inspect|look at)\b/iu

// A negative clause can follow the actual question. Never add tools just
// because an instruction like "don't read my project" names a document.
const noReading=/(?:别|不要|不用|禁止|无需|不准|不必|不许|不得)(?:再|去|直接|擅自|尝试|帮我|给我)*\s*(?:读|查看|访问|打开|浏览|扫描|查找|检查|查(?:看)?项目)|\b(?:do not|don['’]t|never)\s+(?:use|read|open|access|inspect|scan|look at)\s+(?:my |any |the |project )*(?:files?|workspace|folders?|directory|project)\b/iu
const noChange=/(?:别|不要|不用|禁止|无需|不准|不必|不许|不得|不做|不作|不能|不)(?:再|去|做|做出|进行|任何|帮我|直接|随意)*\s*(?:改|修|写|编辑|新建|创建|保存|删除|动(?:我的|这个|当前|任何|里面的)*(?:原件|原文|文件|项目|目录|工作区|文档|电脑))|原件别动|\b(?:no (?:edits?|changes?|writes?)|(?:do not|don['’]t|never) (?:make (?:any )?changes|modify|edit|change|write|alter|delete|save)|without (?:making (?:any )?changes|editing|writing|modifying))\b/iu
const inspectRequest=/(?:读取|读一下|只读|只看|帮我读|看一下|看看|查看|查阅|查找|找一找|搜一下|检查|列出|列一下|文件列表|目录列表|有什么|有啥|有哪些|有没有|哪几|分析一下|列给我|列出来|第一行|末行|最后一行)|\b(?:read|list|show|inspect|find|check|look at|summari[sz]e)\b/iu
const changeRequest=/(?:修改|修复|写入|编辑|制作|创建|生成|新建|导出|另存|保存|更新|合并|改为|改成|替换|改一下|改写|写一|增加|插入|新增|追加|整理成|删除|定时|运行|帮我写|写个)|\b(?:create|write|update|append|save|change|delete|merge|edit|generate|schedule|run|export|insert|make)\b/iu
const explain=/(?:什么是|是什么|什么意思|什么区别|有何区别|有哪些(?:优点|缺点|区别|特点|好处|作用|用途)|(?:如何|怎么|怎样)(?:才能|可以)?(?:读写|读取|查看|创建|保存|打开|生成|编辑|查找|新建|写入|导出)|\b(?:how (?:do (?:i|you)|can (?:i|you)|to)|what is)\b)/iu
const inspection=q=>inspectOnly.test(q)||noChange.test(q)||
  document.test(q)&&inspectRequest.test(q)&&!changeRequest.test(q)&&!frequency.test(q)

// Pick the least intrusive tool set. The ordinary phone job still runs through
// the model and the host checks each actual operation at dispatch.
export function phoneIntent(text,prior,{attachment=false,permit=false}={}){
  const q=String(text||'').normalize('NFKC').trim()
  if(noFiles.test(q)||noReading.test(q))return 'chat'
  if(permit)return 'work'
  if(aboutAssistant(q)||explain.test(q)&&!/(?:帮我|请你|请把|替我|给我|\b(?:please|my)\b)/iu.test(q))return 'chat'
  if(document.test(q)&&inspectRequest.test(q))return 'work'
  if(noChange.test(q))return 'chat'
  if(inspectOnly.test(q)&&document.test(q)&&!attachment)return 'work'
  if(frequency.test(q)&&/(?:计划|提醒|设置|任务|通知|发送|推送|发|天气|查|点|\d:\d|schedule|weather|remind|at \d)/iu.test(q))return 'work'
  if(document.test(q)&&(request.test(q)||/^(?:当前|这个|我的|在|看下|请读|读|写|改|查|帮我)/u.test(q)))return 'work'
  if(!attachment&&publicLookup(q))return 'chat'
  if(prior?.companion&&!prior.chatOnly&&!prior.timer&&!prior.transferred&&!omitNotes(prior)&&follow.test(q))return 'work'
  return 'chat'
}

export function automaticPhoneTurn(text,prior,access,flags={}){
  const work=phoneIntent(text,prior,flags)==='work'
  const scoped=work&&inspection(String(text||'').normalize('NFKC'))
  return {phoneAuto:1,chatOnly:!work,mode:work&&!scoped&&access!=='read'?'review':'read',
    ...(scoped?{limitToRead:true}:{}),
    ...(!work&&!flags.attachment&&flags.lookup!==false?{lookup:'auto'}:{})}
}

// Crossing a provider/device boundary never forwards old tool arguments,
// file references, credentials, approvals or private memory. This view is
// ephemeral; the original transcript and its turn IDs are not rewritten.
export function executionView(chat){
  const last=chat.turns.at(-1)
  if(!chat.phoneHome||!last||!chat.turns.some(t=>t.phoneRoute===1))return {}
  const provider=routeOf(chat,last)
  // A change of route invalidates any summary made for a different recipient.
  // The current provider still gets its own history, including older turns.
  const own=t=>!t.transferred&&!t.borrowed&&!t.originProject&&!t.timer&&!omitNotes(t)&&
    routeOf(chat,t)===provider&&t.companion===last.companion
  if(chat.turns.every(own))return {provider}
  const recent=chat.turns.slice(0,-1)
  const turns=[]
  for(const [i,t] of recent.entries()){
    if(t.transferred||t.borrowed||t.originProject||t.timer||omitNotes(t))continue
    if(own(t)){turns.push(t);continue}
    if(i<recent.length-8)continue
    if(!last.phoneAuto||!last.companion||!t.companion||last.timer||last.carryText!==true||!completedRun(t))continue
    turns.push({id:t.id,status:'done',at:t.at,model:t.model,mode:'read',transferred:true,
      prompt:safe(t.prompt,1600),files:[],media:[],
      items:[{kind:'text',content:safe((t.items||[]).filter(i=>i.kind==='text'&&!i.worker)
        .map(i=>i.content).join('\n'),4200)}]})
  }
  turns.push(last)
  return {provider,turns,notes:[],compression:null,workerMemory:[],workers:[],grants:[],handoff:undefined}
}
