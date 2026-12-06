// Small companion approvals must contain the complete decision material.
export function petRequest(q){
  if(!q||typeof q.summary!=='string'||q.summary.length>2000||q.linked||q.roots?.length||q.skillBody||q.webOrigin||q.worker||q.requestedBy)return null
  if(q.tool==='AskUser')return {call:q.callId,tool:q.tool,summary:q.summary,options:q.options,editing:!!q.editing}
  if(!['Write','Edit'].includes(q.tool)||!q.patch)return null
  if(q.patch&&(typeof q.patch.after!=='string'||q.patch.after.length+(q.patch.before?.length||0)>4500))return null
  return {call:q.callId,tool:q.tool,summary:q.summary,patch:q.patch?{before:q.patch.before,after:q.patch.after}:null}
}
export function petDecision(jobs,request,where,a){
  if(a.grant||a.trust||!request||request.call!==a.call)throw Error('审批请求已失效，请回到对应对话。')
  if(request.tool==='AskUser'&&a.kind==='choose')return jobs.permission(where.chat,where.last,a.call,null,a.choice)
  if(request.tool==='AskUser'&&['edit','back','submit'].includes(a.kind))return jobs.replyQuestion(where.chat,where.last,a.call,a.kind,a.text)
  if(request.tool!=='AskUser'&&['yes','no'].includes(a.kind))return jobs.permission(where.chat,where.last,a.call,a.kind==='yes')
  throw Error('该操作需要明确授权。')
}
