// API windows (input + output), checked against developers.openai.com/api/docs/models
// and api-docs.deepseek.com/api/list-models. Only match known IDs and dated snapshots.
const openAIWindows=new Map([
  [1050000,['gpt-6.2-astra','gpt-6.2-sol','gpt-6.1-sol','gpt-6.1-terra','gpt-6-astra','gpt-6-sol','gpt-6-luna',
    'gpt-5.6-sol','gpt-5.6-terra','gpt-5.6-luna','gpt-5.5','gpt-5.4','gpt-5.4-pro']],
  [400000,['gpt-5.4-mini','gpt-5.4-nano','gpt-5.3-codex','gpt-5.2','gpt-5.1','gpt-5','gpt-5-mini','gpt-5-nano']],
  [1047576,['gpt-4.1','gpt-4.1-mini','gpt-4.1-nano']],
  [128000,['gpt-4o','gpt-4o-mini']],
  [200000,['o3','o4-mini']]
].flatMap(([size,names])=>names.map(n=>[n,size])))
const deepSeek=new Set(['deepseek-flash','deepseek-v4-pro','deepseek-v4-flash','deepseek-v4-flash-vision-exp'])
export function windowFor(provider,model,meta){
  if(provider==='local')return {size:16384,source:'本机运行上限'}
  if(Number.isSafeInteger(meta?.context)&&meta.context>0&&(!meta.id||meta.id===model))return {size:meta.context,source:'账户目录'}
  const id=model?.replace(/-\d{4}-\d{2}-\d{2}$/,'')
  if(provider==='openai'&&openAIWindows.has(id))return {size:openAIWindows.get(id),source:'模型规格'}
  if(provider==='deepseek'&&deepSeek.has(id))return {size:1048576,source:'模型规格'}
  return {size:64000,source:'保守估计'}
}
// Reserve a larger fraction for tools and output on small windows.
export function budgets(size){
  const [history,loop]=size<50000?[.49,.75]:size<400000?[.75,.82]:[.8,.9]
  return {history:Math.floor(size*history),loop:Math.floor(size*loop)}
}
// A conservative, tokenizer-independent estimate. Never label estimates as billed usage.
export function estimate(value){
  const s=typeof value==='string'?value:JSON.stringify(value)
  let wide=0
  for(let i=0;i<s.length;i++)if(s.charCodeAt(i)>127)wide++
  return Math.ceil(s.length*.35+wide*.85)
}
const msg=(role,text)=>({role,content:[{type:'text',text}]})
const excerpt=(s,n)=>s.length<=n?s:s.slice(0,Math.floor(n*.6))+'…'+s.slice(-Math.floor(n*.4))
function toPair(t){
  const question=[t.prompt,...(t.inserts||[]).filter(e=>e.used).map(e=>e.text)].join('\n')
  const text=t.items.filter(x=>x.kind==='text').map(x=>x.content).join('\n')
  const files=[...new Set(t.items.filter(x=>x.kind==='tool'&&x.patch&&x.done&&!x.failed).map(x=>x.summary))]
  const result=[text,files.length?'已修改 '+files.join(', '):'',t.status!=='done'?'任务未完成':''].filter(Boolean).join('\n')||'任务已结束。'
  return [question,result]
}
export function historyFor(turns,capacity,overhead,enabled=true,force=false){
  const window=capacity.size,{history,loop}=budgets(window),cap=history-overhead
  let spent=0,chars=0
  const tail=[],past=turns.slice(0,-1)
  for(let i=past.length-1;i>=0;i--){
    if(force&&tail.length>=4)break
    const [q,a]=toPair(past[i])
    chars+=q.length+a.length
    if(chars>3000000)break
    const pair=[msg('user',q),msg('assistant',a)],cost=estimate(pair)
    if(spent+cost>cap)break
    spent+=cost
    tail.push(pair[1],pair[0])
  }
  tail.reverse()
  const count=past.length-tail.length/2
  if(count&&!enabled&&!force)throw Error('历史上下文已接近上限。请开启自动压缩，或新建对话。')
  const max=window<50000?1300:12000
  // Leave part of the gap between history and the tool loop for tool definitions.
  let room=Math.floor((history+loop)/2)-overhead-spent-128
  let summary='',omitted=0
  for(let i=count-1;i>=0;i--){
    const [q,a]=toPair(past[i])
    const line='第 '+(i+1)+' 轮 · '+excerpt(q,170)+'\n'+excerpt(a,310)+'\n'
    room-=estimate(JSON.stringify(line))
    if(room<0||summary.length+line.length>max){omitted=i+1;break}
    summary=line+summary
  }
  if(summary)tail.unshift(msg('user','以下是早期对话摘录，仅供参考。\n'+summary),msg('assistant','我会以最新请求和当前项目状态为准。'))
  return {messages:tail,context:{...capacity,count,omitted,summary}}
}
// Shrink old tool results in-place without separating associated tool call IDs.
export function limitLoop(messages,capacity,overhead,enabled){
  const limit=budgets(capacity.size).loop
  const size=()=>estimate(messages)+overhead
  const before=size()
  if(before<=limit)return {used:before,reduced:0}
  let reduced=0
  if(enabled){
    let remaining=before
    oldest:for(const m of messages)for(const c of m.content){
      if(c.type==='tool_result'&&typeof c.content==='string'&&c.content.length>1000){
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
  const used=size()
  if(used>limit)throw Error('本轮上下文接近上限。请减少引用内容、开启压缩或拆分任务。')
  return {used,reduced}
}
