// Protocol state only. Never restore a transport, scheduler or grant from disk.
// The host supplies a stable operation id, trusted binding (server, principal,
// project, device, grant generation) and a synchronous compare-and-swap journal.
import {createHash} from 'node:crypto'
export const extension='io.modelcontextprotocol/tasks'
export const taskVersion='2026-07-28'
const metadata='io.modelcontextprotocol/clientCapabilities'
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const hash=value=>createHash('sha256').update(JSON.stringify(value,(_,v)=>object(v)?
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)).digest('hex')
export const toolFingerprint=(name,args)=>hash([name,args])
function check(value,message='Invalid task response'){
  if(!value)throw Error(message)
}
function receipt(result){
  check(object(result)&&Array.isArray(result.content)&&(result.isError===undefined||typeof result.isError==='boolean'))
  check(result.content.every(c=>object(c)&&typeof c.type==='string'&&(c.type!=='text'||typeof c.text==='string')))
  // Transport metadata can vary between two reads of the same result.
  return {status:result.isError?'tool_error':'completed',digest:hash([result.content,result.structuredContent,!!result.isError])}
}
// Date.parse alone accepts locale dates and truncates fractional milliseconds.
// Preserve the tail so a recycled id cannot pass as the same task, including
// when a plugin emits microseconds or nanoseconds.
function timestamp(value){
  const match=typeof value==='string'&&/^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.(\d{1,32}))?(?:Z|[+-]\d\d:?\d\d)$/i.exec(value)
  check(match)
  const ms=Date.parse(value)
  check(Number.isFinite(ms)&&new Date(match[1]).toISOString().slice(0,10)===match[1])
  return [ms,match[2]?.slice(3).replace(/0+$/,'')||'']
}
function snapshot(r,now,previous){
  const [created,createdTail]=timestamp(r.createdAt),[updated,updatedTail]=timestamp(r.lastUpdatedAt)
  check(typeof r.taskId==='string'&&r.taskId.trim()&&r.taskId.length<=512&&
    (updated>created||updated===created&&updatedTail>=createdTail)&&
    (r.ttlMs===null||Number.isSafeInteger(r.ttlMs)&&r.ttlMs>=0)&&
    (r.pollIntervalMs===undefined||Number.isSafeInteger(r.pollIntervalMs)&&r.pollIntervalMs>=0)&&
    Number.isSafeInteger(created+r.ttlMs)&&Number.isSafeInteger(now+(r.pollIntervalMs??1000)))
  const state={taskId:r.taskId,created,createdTail,updated,updatedTail,status:r.status,
    expires:r.ttlMs===null?null:created+r.ttlMs,next:now+(r.pollIntervalMs??1000),inputs:[]}
  check((r.status==='completed'||r.result===undefined)&&(r.status==='failed'||r.error===undefined)&&
    (r.status==='input_required'||r.inputRequests===undefined))
  switch(r.status){
    case 'working':case 'cancelled':break
    case 'completed':Object.assign(state,receipt(r.result));break
    case 'failed':
      check(Number.isInteger(r.error?.code)&&typeof r.error.message==='string')
      state.code=r.error.code
      break
    case 'input_required':
      check(object(r.inputRequests)&&Object.keys(r.inputRequests).length>0&&Object.keys(r.inputRequests).length<=64)
      state.questions={...previous?.questions}
      for(const [key,value] of Object.entries(r.inputRequests)){
        check(key&&key.length<=512&&object(value)&&typeof value.method==='string'&&object(value.params))
        const id=hash(key),body=hash([key,value])
        check(!state.questions[id]||state.questions[id]===body,'Changed input identity')
        state.questions[id]=body
        state.inputs.push(body)
      }
      check(Object.keys(state.questions).length<=128,'Too many task inputs')
      break
    default:throw Error('Unknown task status')
  }
  return state
}

export function taskProbe({operation,binding,version,discovery,rpc,journal,authorize,clock=Date.now,onSnapshot}){
  check(typeof operation==='string'&&operation&&typeof binding==='string'&&binding,'Missing host identity')
  const owner=hash([binding,version])
  const modern=version===taskVersion
  const enabled=modern&&object(discovery?.capabilities?.extensions?.[extension])
  function read(){
    const row=journal.get(operation)
    check(!row||row.owner===owner,'Task scope changed')
    return row
  }
  function write(prior,patch){
    const next={...prior,...patch,owner,revision:(prior?.revision||0)+1}
    check(journal.cas(operation,next.revision-1,next),'Stale task receipt')
    return next
  }
  function observe(row,r){
    // Transient payloads are not journal entries. Publish only after the
    // comparison, reauthorization and durable revision change all succeeded.
    onSnapshot?.(row,r)
    return row
  }
  function permit(method,params){
    check(authorize({operation,binding,method,params})===true,'Task permission expired')
  }
  async function send(row,method,params){
    permit(method,params)
    const response=await rpc(method,structuredClone(params))
    permit(method,params)
    const after=read()
    check(after?.revision===row.revision&&after.taskId===row.taskId,'Stale task receipt')
    check(row.expires==null||clock()<row.expires,'Task expired, outcome unknown')
    check(object(response))
    return response
  }
  async function start(name,args){
    const params={name,arguments:structuredClone(args)}
    if(enabled)params._meta={[metadata]:{extensions:{[extension]:{}}}}
    permit('tools/call',params)
    const prior=read()
    const fingerprint=toolFingerprint(name,args)
    if(prior){
      check(prior.fingerprint===fingerprint,'Operation already bound')
      return prior
    }
    // A crash here leaves an unknown outcome. Never retry tools/call automatically.
    const row=write(null,{fingerprint,status:'unknown',answered:[]})
    const r=await send(row,'tools/call',params)
    if(r.resultType==='task'){
      check(enabled,'Unnegotiated task')
      return observe(write(row,snapshot(r,clock())),r)
    }
    check(!modern||r.resultType==='complete')
    return observe(write(row,receipt(r)),{result:r})
  }
  async function advance(method,answer,readBack=false){
    let row=read()
    const terminal=readBack&&['completed','tool_error'].includes(row?.status)
    check(enabled&&row?.taskId&&(terminal||['working','input_required'].includes(row.status)),'No active negotiated task')
    check(row.expires===null||clock()<row.expires,'Task expired, outcome unknown')
    const params={taskId:row.taskId}
    if(method==='tasks/get'){
      check(clock()>=row.next,'Poll too early')
      const r=await send(row,method,params)
      check(r.resultType==='complete'&&r.taskId===row.taskId)
      const next=snapshot(r,clock(),row)
      check(next.created===row.created&&next.createdTail===(row.createdTail||'')&&
        (next.updated>row.updated||next.updated===row.updated&&next.updatedTail>=(row.updatedTail||'')),'Stale task identity')
      check(!terminal||next.status===row.status&&next.digest===row.digest,'Changed task result')
      return observe(write(row,next),r)
    }
    check(!row.cancel,'Cancellation already requested')
    let intent
    if(method==='tasks/update'){
      const {key,request,response}=answer
      const id=hash([key,request])
      check(typeof key==='string'&&object(response)&&row.inputs.includes(id)&&!row.answered.includes(hash(key)),'Input not outstanding')
      params.inputResponses={[key]:structuredClone(response)}
      check(row.answered.length<128,'Too many task inputs')
      intent={answered:[...row.answered,hash(key)],update:'unknown'}
    }else intent={cancel:'unknown'}
    permit(method,params)
    row=write(row,intent)
    const ack=await send(row,method,params)
    check(ack.resultType==='complete')
    // Acknowledgement is not proof of cancellation or of the tool's effects.
    return write(row,method==='tasks/cancel'?{cancel:'acknowledged'}:{update:'acknowledged'})
  }
  return {start,inspect:read,get:()=>advance('tasks/get'),readBack:()=>advance('tasks/get',null,true),
    cancel:()=>advance('tasks/cancel'),update:answer=>advance('tasks/update',answer)}
}
