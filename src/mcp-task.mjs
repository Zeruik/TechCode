// Local protocol harness only. No transport, scheduler or automatic authorization.
// The host supplies a stable operation id, trusted binding (server, principal,
// project, device, grant generation) and a synchronous compare-and-swap journal.
import {createHash} from 'node:crypto'
const extension='io.modelcontextprotocol/tasks'
const metadata='io.modelcontextprotocol/clientCapabilities'
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
function check(value,message='Invalid task response'){
  if(!value)throw Error(message)
}
function receipt(result){
  check(object(result)&&Array.isArray(result.content)&&(result.isError===undefined||typeof result.isError==='boolean'))
  return {status:result.isError?'tool_error':'completed',digest:hash(result)}
}
function snapshot(r,now){
  const created=Date.parse(r.createdAt),updated=Date.parse(r.lastUpdatedAt)
  check(typeof r.taskId==='string'&&r.taskId.length>0&&r.taskId.length<=512&&
    Number.isFinite(created)&&updated>=created&&
    (r.ttlMs===null||Number.isSafeInteger(r.ttlMs)&&r.ttlMs>=0)&&
    (r.pollIntervalMs===undefined||Number.isSafeInteger(r.pollIntervalMs)&&r.pollIntervalMs>=0))
  const state={taskId:r.taskId,created,updated,status:r.status,
    expires:r.ttlMs===null?null:created+r.ttlMs,next:now+(r.pollIntervalMs??1000),inputs:[]}
  switch(r.status){
    case 'working':case 'cancelled':break
    case 'completed':Object.assign(state,receipt(r.result));break
    case 'failed':
      check(Number.isInteger(r.error?.code)&&typeof r.error.message==='string')
      state.code=r.error.code
      break
    case 'input_required':
      check(object(r.inputRequests)&&Object.keys(r.inputRequests).length>0)
      state.inputs=Object.keys(r.inputRequests).map(key=>hash([key,r.inputRequests[key]]))
      break
    default:throw Error('Unknown task status')
  }
  return state
}

export function taskProbe({operation,binding,version,discovery,rpc,journal,authorize,clock=Date.now}){
  check(typeof operation==='string'&&operation&&typeof binding==='string'&&binding,'Missing host identity')
  const owner=hash([binding,version])
  const modern=version==='2026-07-28'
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
  function permit(method,params){
    check(authorize({operation,binding,method,params})===true,'Task permission expired')
  }
  async function send(row,method,params){
    permit(method,params)
    const response=await rpc(method,structuredClone(params))
    permit(method,params)
    check(read()?.revision===row.revision,'Stale task receipt')
    check(object(response))
    return response
  }
  async function start(name,args){
    const params={name,arguments:structuredClone(args)}
    if(enabled)params._meta={[metadata]:{extensions:{[extension]:{}}}}
    permit('tools/call',params)
    const prior=read()
    const fingerprint=hash([name,args])
    if(prior){
      check(prior.fingerprint===fingerprint,'Operation already bound')
      return prior
    }
    // A crash here leaves an unknown outcome. Never retry tools/call automatically.
    const row=write(null,{fingerprint,status:'unknown',answered:[]})
    const r=await send(row,'tools/call',params)
    if(r.resultType==='task'){
      check(enabled,'Unnegotiated task')
      return write(row,snapshot(r,clock()))
    }
    check(!modern||r.resultType==='complete')
    return write(row,receipt(r))
  }
  async function advance(method,answer){
    let row=read()
    check(enabled&&row?.taskId&&['working','input_required'].includes(row.status),'No active negotiated task')
    check(row.expires===null||clock()<row.expires,'Task expired, outcome unknown')
    const params={taskId:row.taskId}
    if(method==='tasks/get'){
      check(clock()>=row.next,'Poll too early')
      const r=await send(row,method,params)
      check(r.resultType==='complete'&&r.taskId===row.taskId)
      const next=snapshot(r,clock())
      check(next.created===row.created&&next.updated>=row.updated,'Stale task identity')
      return write(row,next)
    }
    check(!row.cancel,'Cancellation already requested')
    let intent
    if(method==='tasks/update'){
      const {key,request,response}=answer
      const id=hash([key,request])
      check(typeof key==='string'&&object(response)&&row.inputs.includes(id)&&!row.answered.includes(hash(key)),'Input not outstanding')
      params.inputResponses={[key]:structuredClone(response)}
      intent={answered:[...row.answered,hash(key)]}
    }else intent={cancel:'unknown'}
    permit(method,params)
    row=write(row,intent)
    const ack=await send(row,method,params)
    check(ack.resultType==='complete')
    // Acknowledgement is not proof of cancellation or of the tool's effects.
    return write(row,method==='tasks/cancel'?{cancel:'acknowledged'}:{update:'acknowledged'})
  }
  return {start,get:()=>advance('tasks/get'),cancel:()=>advance('tasks/cancel'),update:answer=>advance('tasks/update',answer)}
}
