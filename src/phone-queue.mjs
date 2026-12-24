import {routeOf} from './phone-route.mjs'
import {safe} from './phone-policy.mjs'
import {hasSecret} from './providers.mjs'
import {permitted} from './mobile-models.mjs'

// Derive affordances and authorize mutations from the same live state. A
// desktop-selected chat is deliberately not part of the authority here.
export function queueState(port,chat,entry,menu){
  const last=chat.turns.at(-1), items=chat.followups||[], job=entry?.job
  const stopping=!!(entry&&(job?.controller?.signal.aborted||!['running','queued'].includes(last.status)))
  const mine=last.companion===port.device
  const owned=row=>row.device===port.device&&typeof row.id==='string'&&typeof row.text==='string'
  const usable=!!(port.control&&!chat.archived)
  const queuePaused=!!(items.length&&(!entry||chat.paused))
  const locked=!!(job?.pending?.size||job?.requests?.length)
  const selection=menu?.selection
  const provider=routeOf(chat)
  const stale=menu&&(!selection||selection.provider!==provider||selection.model!==last.model||selection.effort!==last.effort)
  const reason=!usable?'请在电脑确认对话和发言权限。':!entry?'':!mine?'只能操作这台手机发起的任务。':
    last.workPermit?'本次授权仅限原任务。请先停止或等待结束。':
    stopping?'正在停止，请稍候。':stale?'请先在电脑核对模型授权。':last.chatSearch?'联网查询不能中途插入或排队。':''
  const canSteer=!!entry&&!reason&&!locked&&!last.workPermit&&(last.inserts?.length||0)<24
  const canQueue=!!entry&&!reason&&!locked&&!queuePaused&&!last.workPermit&&items.length<24
  const draftable=row=>usable&&owned(row)&&row.text.length<=4000&&!!row.text.trim()&&safe(row.text,4000)===row.text&&!hasSecret(row.text)
  const first=items[0]?.route
  const canResumeQueue=!!(!entry&&queuePaused&&menu&&first&&['chat','work','auto'].includes(first.kind)&&
    items.every(row=>draftable(row)&&!row.review&&row.route?.permission===first.permission&&row.route?.provider===first.provider&&row.route?.kind===first.kind&&row.route?.model===first.model&&row.route?.effort===first.effort)&&
    permitted(menu,{provider:first.provider||provider,model:first.model,effort:first.effort}))
  const queueReason=reason||(queuePaused&&items.some(row=>owned(row)&&row.review)?'异常退出前有消息可能已处理。请取回核对，避免重复执行。':queuePaused?'旧队列已暂停。新消息不会带上旧队列。':items.length>=24?'队列已满，请先取回一条。':
    locked?'请先处理当前审批，再插入或排队。':entry&&!canSteer?'本轮插入次数已满。':'')
  return {stopping,queuePaused,canQueue,canSteer,canResumeQueue,queueReason,
    ...(canResumeQueue?{queueSelection:{provider:first.provider||provider,model:first.model,effort:first.effort},queueKind:first.kind,...(first.kind==='auto'?{queuePermission:first.permission}:{})}:{}),
    queueItems:items.map(row=>{
      const canRecall=draftable(row)&&!!port.recall&&!stopping&&!locked&&(!entry||mine)
      const canPromote=canSteer&&!queuePaused&&!row.review&&draftable(row)
      return {id:row.id,...(owned(row)&&row.omitMemory?{omitMemory:true}:{}),text:owned(row)?safe(row.text,160):'来自其他设备的消息',canRecall,canPromote,
        ...(canRecall?{length:row.text.length}:{}),
        ...(owned(row)&&row.review?{recovery:'uncertain'}:
          owned(row)&&row.unusedInsert?{recovery:'unused'}:{}),
        reason:!owned(row)?'这条消息来自电脑或其他设备。':!draftable(row)?'请在电脑处理这条消息。':
          row.review?'上次异常退出，无法确认是否已处理。取回后请核对，避免重复执行。':
          queuePaused&&!canResumeQueue?'请先取回消息，再确认模型和发送方式。':canPromote?'':queueReason}
    })}
}
