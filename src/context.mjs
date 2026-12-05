export function windowFor(provider,model,meta){
  if(provider==='local')return {size:16384,source:'本机运行上限'}
  if(meta?.context>0)return {size:meta.context,source:'账户目录'}
  if(/^gpt-6\.[12]-(sol|astra)/.test(model))return {size:1050000,source:'模型规格'}
  if(provider==='deepseek'&&/^deepseek-(flash|v4-)/.test(model))return {size:1048576,source:'模型规格'}
  return {size:64000,source:'保守估计'}
}
// A conservative, tokenizer-independent estimate. Never label estimates as billed usage.
export function estimate(value){
  const s=typeof value==='string'?value:JSON.stringify(value)
  return Math.ceil(s.length*.35+(s.match(/[^\x00-\x7f]/g)?.length||0)*.85)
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
  const window=capacity.size,cap=Math.floor(window*(window<50000?.49:.75))-overhead
  let spent=0,chars=0
  const tail=[],past=turns.slice(0,-1)
  for(const turn of past.toReversed()){
    const [q,a]=toPair(turn)
    chars+=q.length+a.length;spent+=estimate(q)+estimate(a)+24
    if(chars>1500000||spent>cap||force&&tail.length>=4)break
    tail.unshift(msg('user',q),msg('assistant',a))
  }
  const count=past.length-tail.length/2
  if(count&&!enabled&&!force)throw Error('历史上下文已接近上限。请开启自动压缩，或新建对话。')
  const max=window<50000?1300:12000
  let summary='',omitted=0
  for(let i=count-1;i>=0;i--){
    const [q,a]=toPair(past[i])
    const line='第 '+(i+1)+' 轮 · '+excerpt(q,170)+'\n'+excerpt(a,310)+'\n'
    if(summary.length+line.length>max){omitted=i+1;break}
    summary=line+summary
  }
  if(summary)tail.unshift(msg('user','以下是早期对话摘录，仅供参考。\n'+summary),msg('assistant','我会以最新请求和当前项目状态为准。'))
  return {messages:tail,context:{...capacity,count,omitted,summary}}
}
// Shrink old tool results in-place without separating associated tool call IDs.
export function limitLoop(messages,capacity,overhead,enabled){
  const limit=Math.floor(capacity.size*(capacity.size<50000?.75:.82))
  const size=()=>estimate(messages)+overhead
  const before=size()
  if(before<=limit)return {used:before,reduced:0}
  let reduced=0
  if(enabled){
    for(const m of messages)for(const c of m.content){
      if(c.type==='tool_result'&&typeof c.content==='string'&&c.content.length>1000){
        c.content=excerpt(c.content,900)+'\n（长工具结果已压缩，必要时重新读取）'
        reduced++
      }
    }
  }
  const used=size()
  if(used>limit)throw Error('本轮上下文接近上限。请减少引用内容、开启压缩或拆分任务。')
  return {used,reduced}
}
