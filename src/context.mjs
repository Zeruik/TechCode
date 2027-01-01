import {officialModel} from './official-models.mjs'
import {omitNotes} from './turn-privacy.mjs'
import {contextTurn,presentedTurn,reviewMessage} from './run-projection.mjs'
// API windows (input + output), checked against developers.openai.com/api/docs/models
// and api-docs.deepseek.com/api/list-models. Only match known IDs and dated snapshots.
const openAIWindows=new Map([
  [1050000,['gpt-6.3-astra','gpt-6.2-astra','gpt-6.2-sol','gpt-6.1-sol','gpt-6.1-terra','gpt-6-astra','gpt-6-sol','gpt-6-luna',
    'gpt-5.6-sol','gpt-5.6-terra','gpt-5.6-luna','gpt-5.5','gpt-5.4','gpt-5.4-pro']],
  [400000,['gpt-5.4-mini','gpt-5.4-nano','gpt-5.3-codex','gpt-5.2','gpt-5.1','gpt-5','gpt-5-mini','gpt-5-nano']],
  [1047576,['gpt-4.1','gpt-4.1-mini','gpt-4.1-nano']],
  [128000,['gpt-4o','gpt-4o-mini']],
  [200000,['o3','o4-mini']]
].flatMap(([size,names])=>names.map(n=>[n,size])))
const deepSeek=new Set(['deepseek-flash','deepseek-v4-pro','deepseek-v4-flash','deepseek-v4-flash-vision-exp'])
export function windowFor(provider,model,meta){
  if(provider==='local')return {size:meta?.id===model&&Number.isSafeInteger(meta.localContext)&&meta.localContext>0?Math.min(meta.localContext,2097152):16384,source:'本机运行上限'}
  const input=provider==='openai'&&/^gpt-6\.3-astra(?:-\d{4}-\d{2}-\d{2})?$/u.test(model)?{maxInput:922000}:{}
  if(Number.isSafeInteger(meta?.context)&&meta.context>0&&(!meta.id||meta.id===model))return {...input,size:meta.context,source:'账户目录'}
  const id=model?.replace(/-\d{4}-\d{2}-\d{2}$/,'')
  const verified=officialModel(provider,model)?.size
  if(verified)return {...input,size:verified,source:'模型规格'}
  if(provider==='openai'&&openAIWindows.has(id))return {...input,size:openAIWindows.get(id),source:'模型规格'}
  if(({glm:['glm-5.4','glm-5.3'],kimi:['kimi-k3.1-pro'],minimax:['MiniMax-M4','MiniMax-M3.1-Flash'],
    mimo:['mimo-v2.5','mimo-v2.6-pro','mimo-v2.6-pro-ultraspeed','mimo-v2.6-flash']})[provider]?.includes(id))return {size:1000000,source:'模型规格'}
  if(provider==='deepseek'&&deepSeek.has(id))return {size:1048576,source:'模型规格'}
  return {size:64000,source:'保守估计'}
}
// A restored or queued turn can outlive the catalog entry used to plan it.
// The request body uses its own local profile. Never budget more than that
// profile, or raise a smaller provider/model limit based on a preference.
export function executionWindow({provider,model,window,localService}){
  const current=window||windowFor(provider,model)
  const cap=localService?.context
  if(provider!=='local'||localService?.model&&localService.model!==model||
     !Number.isSafeInteger(cap)||cap<4096||cap>=current.size)return current
  return {...current,size:cap,source:'本机运行上限'}
}
// Reserve a larger fraction for tools and output on small windows.
export function budgets(size,maxInput=Infinity){
  const [history,loop]=size<50000?[.49,.75]:size<400000?[.75,.82]:[.8,.9]
  return {history:Math.floor(size*history),loop:Math.min(maxInput,Math.floor(size*loop))}
}
// A conservative, tokenizer-independent estimate. Never label estimates as billed usage.
export function estimate(value){
  let images=0
  const s=typeof value==='string'?value:JSON.stringify(value,(_key,v)=>{
    if(v?.type==='image'&&v.source?.type==='base64'){images++;return '[image]'}
    return v
  })
  let wide=0
  for(let i=0;i<s.length;i++)if(s.charCodeAt(i)>127)wide++
  return Math.ceil(s.length*.35+wide*.85)+images*2048
}
const msg=(role,text)=>({role,content:[{type:'text',text}]})
const excerpt=(s,n)=>s.length<=n?s:s.slice(0,Math.floor(n*.6))+'…'+s.slice(-Math.floor(n*.4))
// Keep the original file reference with its own turn, never with the next turn's active tab.
export function editorHint(tab){
  if(!tab?.name)return ''
  return '发送时的编辑器文件 '+JSON.stringify(tab.name)+(tab.dirty?'（有未保存的修改）':'')+'。\n'
}
function toPair(t){
  const origin=t.originProject?'历史工作目录中的记录，请重新核实文件。\n':''
  const media=t.media?.length?'\n该轮附件名称（未再次发送内容）'+JSON.stringify(t.media.map(m=>
    m.pdfScope?{name:m.name,scope:m.pdfScope==='all'?'整份':'第 '+m.pdfScope+' 页'}:m.name)):''
  const question=[origin+editorHint(t.editor)+t.prompt+media,...(t.inserts||[]).filter(e=>e.used).map(e=>editorHint(e.editor)+e.text)].join('\n')
  const text=t.items.filter(x=>x.kind==='text').map(x=>x.content).join('\n')
  const files=[...new Set(t.items.filter(x=>x.kind==='tool'&&x.patch&&x.done&&!x.failed).map(x=>x.summary))]
  const result=[text,files.length?'已修改 '+files.join(', '):'',t.status!=='done'?'任务未完成':''].filter(Boolean).join('\n')||'任务已结束。'
  return [question,result]
}
const pair=t=>{
  if(omitNotes(t))return []
  const [q,a]=toPair(t)
  return [msg('user',q),msg('assistant',a)]
}
const summaries=text=>text?[msg('user','以下是早期对话摘录，仅供参考。\n'+text),msg('assistant','我会以最新请求和当前项目状态为准。')]:[]
const summaryCost=text=>text?estimate(summaries(text)):0
// Finalized turns are immutable. Avoid re-serializing a long history on every draft edit.
const costs=new WeakMap()
function turnCost(t){
  if(omitNotes(t))return 0
  if(costs.has(t))return costs.get(t)
  const n=estimate(pair(t))
  if(!['running','queued'].includes(t.status))costs.set(t,n)
  return n
}
export function compressionFor(chat){
  if(!chat)return null
  const {turns}=chat
  // v1.5 kept the last excerpt only on the turn. Explicit null means the user restored it.
  const saved=chat.compression===undefined?turns?.findLast(t=>t.context?.count!=null)?.context:chat.compression
  if(!saved?.count||typeof saved.summary!=='string'||!turns?.[saved.count-1]||saved.through&&saved.through!==turns[saved.count-1].id)return null
  if(!saved.excludesPrivate&&turns.slice(0,saved.count).some(omitNotes))return null
  return saved
}
export function historyCost(turns,compression){
  let cost=summaryCost(compression?.summary)
  for(let i=compression?.count||0;i<turns.length;i++)cost+=turnCost(turns[i])
  return cost
}
// The previous API call may contain transient tools, images and worker results.
// Rebuild the estimate for the next turn from the same history sent by the agent.
export function occupancy(chat,model,memory='',draft='',persona){
  const turns=chat?.turns||[],last=turns.at(-1),same=last?.model===model
  const live=same&&last?.status==='running'&&last.context?.used!=null
  const c=same?last?.context:null,compression=compressionFor(chat)
  const delta=estimate(draft)
  const fixed=(c?.baseline||0)+estimate(memory)+estimate(chat?.memory||'')+(persona?.name||persona?.bio?estimate(persona):0)
  const retained=historyCost(live?turns.slice(0,-1):turns,compression)
  const stream=live?last.items.findLast(x=>x.kind==='text'&&x.id===c.part)?.content:''
  const base=live?(c.actual?c.actual+(c.output||0):c.used+estimate(stream||'')):fixed+retained
  return {used:base+delta,delta,retained,fixed,live,compression,c}
}
export function historyFor(turns,capacity,overhead,enabled=true,force=false,previous=null){
  const window=capacity.size,{history,loop}=budgets(window,capacity.maxInput),cap=history-overhead
  let spent=0,chars=0
  const past=turns.slice(0,-1),prior=compressionFor({turns:past,compression:previous})
  // An old summary may include a pinned file or goal from *outside* its
  // excerpt range. Rebuild it from the original, still-visible turns if
  // any completion changed. Preserve prior omissions and never alter disk.
  let review=false
  for(let i=0;i<past.length;i++){
    const source=past[i],view=contextTurn(source)
    if(view===source)continue
    past[i]=view
    if(!omitNotes(source))review=true
  }
  const refresh=review&&!!prior
  const start=prior?.count||0,before=historyCost(past,prior)
  let count=past.length
  for(let i=past.length-1;i>=start;i--){
    const cost=turnCost(past[i])
    chars+=cost/.35
    if(chars>3000000)break
    if(spent+cost>cap)break
    spent+=cost;count--
  }
  const total=Math.floor((history+loop)/2)-overhead
  // Keep goal and progress ahead of file references. A long path must not
  // inflate the fixed summary until a small context can't send the next turn.
  const buildPinned=()=>{
    const goal=presentedTurn(turns.findLast(t=>t?.goal&&!omitNotes(t)))?.goal
    const parts=review?[reviewMessage]:[]
    if(goal)parts.push('目标：'+goal.text.slice(0,4000))
    const steps=(goal?.steps||[]).slice(-3).map(s=>'- ['+s.state+'] '+String(s.evidence||'').slice(0,240))
    if(steps.length)parts.push('最近的进度与阻碍：\n'+steps.join('\n'))
    const live=(omitNotes(turns.at(-1))?[]:turns.at(-1)?.workers||[]).filter(w=>['queued','running','approval'].includes(w.status))
    if(live.length)parts.push('未完成的子 Agent：\n'+live.map(w=>w.name+' · '+String(w.task||'').slice(0,200)).join('\n'))
    const header='压缩时固定保留以下约束：\n'
    const core=parts.length?header+parts.join('\n'):''
    const files=new Set()
    for(let t=past.length-1;t>=0;t--){
      if(omitNotes(past[t]))continue
      const items=past[t]?.items||[]
      for(let i=items.length-1;i>=0;i--){
        const x=items[i]
        if(x.kind==='tool'&&x.done&&!x.failed&&x.patch&&typeof x.summary==='string'&&x.summary.trim())files.add(x.summary)
      }
    }
    if(!files.size)return core
    // Budget complete recent paths, not pieces that could be mistaken for
    // real filenames. Older records remain available in the saved conversation.
    const available=Math.max(0,total-summaryCost(core)-128)
    // Where room allows, make space for at least one ordinary long path
    // before spending the rest on older conversational excerpts.
    const budget=Math.min(window<50000?700:6000,available,Math.max(380,Math.floor(available*.46)))
    const base=(core?core+'\n':header)+'已修改的关键文件：'
    const line=kept=>{
      const omitted=files.size-kept.length
      return [...kept,...(omitted?['另有 '+omitted+' 项未列出']:[])].join('、')
    }
    const kept=[]
    let checked=0
    for(const file of files){
      if(checked++>=20)break
      const next=[...kept,file]
      if(summaryCost(base+line(next))-summaryCost(core)<=budget)kept.push(file)
    }
    const combined=base+line(kept)
    return summaryCost(combined)-summaryCost(core)<=budget?combined:core
  }
  const needed=count>start||start>0&&before>total
  if(needed&&!enabled&&!force)throw Error('历史上下文已接近上限。请开启自动压缩，或新建对话。')
  let pinned,pinnedCost
  function pack(n){
    pinned??=buildPinned()
    pinnedCost??=summaryCost(pinned)
    const max=window<50000?1300:12000
    let suffix=spent
    for(let i=count;i<n;i++)suffix-=turnCost(past[i])
    let room=total-suffix-128-pinnedCost
    let summary='',omitted=prior?.omitted||0
    // Never resurrect omitted turns on a larger window.
    for(let i=n-1;i>=omitted;i--){
      if(omitNotes(past[i]))continue
      const [q,a]=toPair(past[i])
      const line='第 '+(i+1)+' 轮 · '+excerpt(q,170)+'\n'+excerpt(a,310)+'\n'
      room-=estimate(JSON.stringify(line))
      if(room<0||summary.length+line.length>max){omitted=i+1;break}
      summary=line+summary
    }
    summary=(pinned?pinned+'\n\n':'')+summary
    const after=summaryCost(summary)+suffix
    return {count:n,through:past[n-1]?.id,omitted,summary,before,after,manual:!!force,excludesPrivate:true}
  }
  let compression=prior
  if(needed||refresh||force&&start<past.length){
    const target=force?Math.max(count,Math.min(start+1,past.length),past.length-2):count
    let next=pack(target)
    // Wrapping one short exchange can cost more than the original pair.
    for(let n=target+1;!refresh&&next.after>=before&&n<=Math.min(past.length,target+2);n++)next=pack(n)
    if(refresh&&next.summary===prior.summary&&next.count===prior.count&&next.omitted===prior.omitted)compression=prior
    else if(refresh?next.after<=total:next.after<before)compression=next
    else if((refresh||needed&&before>total)&&count>0){
      compression={count,through:past[count-1]?.id,omitted:count,summary:pinned,before,after:spent+pinnedCost,manual:!!force,excludesPrivate:true}
    }
  }
  const prefix=compression?.count||0,summary=compression?.summary||''
  const messages=summaries(summary)
  for(let i=prefix;i<past.length;i++)messages.push(...pair(past[i]))
  return {messages,compression,context:{...capacity,count:prefix,omitted:compression?.omitted||0,summary}}
}
// The gateway also bounds serialized, non-image input. On large windows a
// long sequence of ASCII arguments can reach this before its token budget.
export const MAX_INPUT_CHARS=2200000
const inputChars=value=>JSON.stringify(value,(_,v)=>v?.type==='image'&&v.source?.type==='base64'?'[image]':v).length
// The adapters restore provider-specific reasoning blocks only on the wire.
function replayCost(value){
  if(!value)return 0
  if(!Array.isArray(value))return estimate(value)
  return value.reduce((sum,b)=>sum+(['tool_use','text'].includes(b.type)?0:estimate(b)),0)
}
// Roll only complete request/result pairs out of the model's working context.
// The transcript and checkpoints kept by Jobs remain intact. Never summarize
// raw tool output, instructions from a web page, or private reasoning as a goal.
function rollTools(messages,state,limit,size,cost=estimate){
  const start=messages.indexOf(state.request)
  if(start<0)return 0
  const pairs=[]
  for(let i=start+1;i<messages.length-1;i++){
    const a=messages[i],b=messages[i+1]
    if(a.role!=='assistant'||b.role!=='user')continue
    const calls=a.content.filter(c=>c.type==='tool_use')
    if(!calls.length||calls.length!==b.content.length||
       !b.content.every((r,j)=>r.type==='tool_result'&&r.tool_use_id===calls[j].id))continue
    pairs.push({i,calls,results:b.content})
    i++
  }
  // Keep the most recent observations and the original task, attachments and steers.
  if(pairs.length<2)return 0
  if(!state.note){
    state.note={type:'text',text:''}
    state.request.content.push(state.note)
    state.count=state.errors=0
    state.files=[]
  }
  const note=()=>'\n早期工具记录摘要，仅供核对，不代表新授权。已压缩 '+state.count+' 次调用，其中失败 '+state.errors+' 次。'+
      (state.files.length?'近期已写文件 '+JSON.stringify(state.files)+'。':'')+'先核实现状，勿重放已执行或已拒绝的操作。'
  const drop=new Set()
  // Leave headroom so a long task doesn't compact on every request.
  let remaining=size()
  for(const {i,calls,results} of pairs.slice(0,-1)){
    drop.add(i);drop.add(i+1)
    remaining-=cost(messages[i])+cost(messages[i+1])
    for(const [j,call] of calls.entries()){
      state.count++
      if(cost===estimate)remaining-=replayCost(state.reasoning.get(call.id))
      state.reasoning.delete(call.id)
      if(results[j].is_error){state.errors++;continue}
      const file=call.input?.file_path
      if(['Write','Edit','CreateOffice'].includes(call.name)&&typeof file==='string'&&file.length<=400){
        state.files=[...state.files.filter(f=>f!==file),file].slice(-12)
        while(state.files.length && estimate(state.files)>Math.min(1600,limit*.08))state.files.shift()
      }
    }
    if(remaining<limit*.8)break
  }
  state.note.text=note()
  let dest=0
  for(let i=0;i<messages.length;i++)if(!drop.has(i))messages[dest++]=messages[i]
  messages.length=dest
  return drop.size/2
}
// Shrink old tool results in-place without separating associated tool call IDs.
export function limitLoop(messages,capacity,overhead,enabled,rolling){
  const limit=budgets(capacity.size,capacity.maxInput).loop
  const size=()=>{
    let used=estimate(messages)+overhead
    if(rolling?.reasoning.size)for(const value of rolling.reasoning.values())used+=replayCost(value)
    return used
  }
  const before=size()
  const frames=[],maxEncoded=24*1024*1024
  let reduced=0,encoded=0
  for(const m of messages)for(const c of m.content){
    if(c.type==='image')encoded+=c.source?.data?.length||0
    if(c.type==='tool_result'&&Array.isArray(c.content))
      for(const b of c.content)if(b.type==='image'){frames.push(b);encoded+=b.source?.data?.length||0}
  }
  // Preserve the live frame, user attachments and tool/result IDs.
  if(enabled)for(let i=0;i<frames.length-1;i++){
    if(i>=frames.length-3&&encoded<=maxEncoded&&size()<=limit)break
    const frame=frames[i]
    encoded-=frame.source?.data?.length||0
    delete frame.source
    frame.type='text'
    frame.text='早期工具画面已压缩，请参考最新画面。'
    reduced++
  }
  if(encoded>maxEncoded)throw Error('图片总量过大。请减少附件或开启压缩。')
  let now=reduced?size():before
  const room=MAX_INPUT_CHARS-Math.ceil(overhead/.35)-4096
  if(enabled&&rolling&&room>0&&now>=room*.35){
    const chars=()=>inputChars(messages)
    if(chars()>room){
      reduced+=rollTools(messages,rolling,room,chars,inputChars)
      now=size()
    }
  }
  if(now<=limit)return {before,used:now,reduced}
  if(enabled){
    let remaining=now
    oldest:for(const m of messages)for(const c of m.content){
      // Drop consumed pairs before touching a pending receipt, even after a steer.
      if(m.content===rolling?.unread)continue
      if(c.type==='tool_result'&&typeof c.content==='string'&&c.content.length>1000&&!c.content.startsWith('[TechCode extension preview] ')){
        const cost=estimate(c)
        c.content=excerpt(c.content,900)+'\n（长工具结果已压缩，必要时重新读取）'
        reduced++
        remaining-=cost-estimate(c)
        if(remaining<=limit){
          remaining=size()
          if(remaining<=limit)break oldest
        }
      }
    }
  }
  let used=size()
  if(enabled&&rolling&&used>limit){
    reduced+=rollTools(messages,rolling,limit,size)
    used=size()
  }
  if(used>limit&&enabled&&rolling?.unread?.some(r=>typeof r.content==='string'&&r.content.length>1000))
    throw Error('未读工具结果过大，无法完整交给模型。请先核对执行记录，再缩小读取范围或分段读取。请勿重复执行写入。')
  if(used>limit)throw Error('本轮上下文接近上限。请减少引用内容、开启压缩或拆分任务。')
  return {before,used,reduced}
}
