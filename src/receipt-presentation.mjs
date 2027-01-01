import {mayAffect,runSummary,returnedTool,unconfirmedTool} from './run-projection.mjs'

const digestPattern=/^[0-9a-f]{64}$/
const fileWrite=k=>k==='Write'||k==='Edit'
const validDigest=v=>typeof v==='string'&&digestPattern.test(v)
const validId=id=>typeof id==='string'&&id.trim().length>0
const linked=(item,proof)=>!!item&&!!proof&&validId(item.id)&&
  typeof item.summary==='string'&&typeof proof.file==='string'&&
  proof.callId===item.id&&proof.file===item.summary

// This is a view index, not an operation ledger. Invalid/duplicate invocation
// identities invalidate certification throughout the view. Duplicate proof
// records have no authoritative revision ordering here, so select none.
export function receiptHistory(turn){
  const tools=[]
  const byId=new Map()
  if(!turn||typeof turn!=='object'||Array.isArray(turn))return {valid:false,tools,byId,evidence:new Map(),ambiguous:new Set()}
  const source=turn.items??[]
  if(!Array.isArray(source))return {valid:false,tools,byId,evidence:new Map(),ambiguous:new Set()}
  let valid=true
  for(const item of source){
    if(!item||typeof item!=='object'||Array.isArray(item)){valid=false;continue}
    if(item.kind!=='tool')continue
    tools.push(item)
    if(!validId(item.id)||byId.has(item.id)){valid=false;continue}
    byId.set(item.id,item)
  }
  let run
  if(turn.execution){
    // Match the existing work-map handling of a review-needed yet valid tape.
    run=runSummary(turn.runNeedsReview?{id:turn.id,goal:turn.goal,execution:turn.execution}:turn)
    if(!run?.v)valid=false
    else if(turn.runNeedsReview)run={...run,phase:'unknown'}
  }
  // Valid old records may have no run tape; preserve receipt display without
  // equating a legacy outcome with verified whole-task completion.
  const phases=new Map([['error','failed'],['stopped','stopped'],['done','done'],['running','running'],['waiting','waiting'],['queued','queued'],['stopping','stopping']])
  const fallback=turn.runNeedsReview?'unknown':(phases.get(turn.status)||(turn.end?'stopped':'running'))
  const phase=run?.phase??fallback
  const evidence=new Map(),ambiguous=new Set()
  for(const f of Array.isArray(turn.artifacts)?turn.artifacts:[]){
    if(!f||!validId(f.callId)||!byId.has(f.callId))continue
    if(ambiguous.has(f.callId))continue
    if(evidence.has(f.callId)){ambiguous.add(f.callId);evidence.delete(f.callId)}
    else evidence.set(f.callId,f)
  }
  return {valid,tools,byId,evidence,ambiguous,run,phase}
}

// A protocol-return fingerprint/digest is not a physical effect checksum.
export function effectEvidence(item,proof){
  if(!item||!returnedTool(item))return 'unknown'
  if(fileWrite(item.tool)&&linked(item,proof)&&validDigest(proof.sha256)){
    if(proof.verified===false)return 'changed'
    if(proof.verified===true)return 'verified'
  }
  // Keep existing specialized verified result semantics.
  if(item.tool==='CreateVideo'&&item.video?.frames>0&&validDigest(item.video.sha256))return 'verified'
  if(item.tool==='CreateOffice'&&(item.verifiedParagraphs>0||item.verifiedSlides>0)&&
      item.office&&validDigest(item.office.sha256))return 'verified'
  return 'unknown'
}

// No new executor meaning is assigned to unconfirmedTool or returnedTool.
export function receiptActionState(item,phase,proof){
  if(item.denied)return 'denied'
  if(unconfirmedTool(item))return 'unknown'
  if(item.failed)return 'failed'
  if(!item.done){
    if(['unknown','stopped','done','failed'].includes(phase)||item.end)return mayAffect(item.tool)?'unknown':'stopped'
    if(item.askedAt&&item.denied==null&&phase==='waiting')return 'waiting'
    return phase==='stopping'?'stopping':'running'
  }
  const state=effectEvidence(item,proof)
  return state==='verified'||state==='changed'?state:'received'
}

export function receiptSummary(turn){
  const h=receiptHistory(turn)
  const empty={valid:h.valid,total:h.tools.length,received:0,verified:0,changed:0,
    failed:0,denied:0,unknown:0,ambiguous:0}
  if(!h.valid)return empty // UI never displays these counters as certified.
  const c={...empty,ambiguous:h.ambiguous.size}
  for(const i of h.tools){
    const state=receiptActionState(i,h.phase,h.evidence.get(i.id))
    if(['received','verified','changed'].includes(state))c.received++
    if(state==='verified')c.verified++
    if(state==='changed')c.changed++
    if(state==='failed')c.failed++
    if(state==='denied')c.denied++
    if(state==='unknown')c.unknown++
  }
  return c
}

// A generated patch or a returned callback alone does not attest a file.
// Keep independently verified partial writes visible after a later failure.
export function verifiedFileCount(turn){
  if(!turn?.items?.some?.(i=>i?.patch))return 0
  const h=receiptHistory(turn)
  if(!h.valid)return 0
  const files=new Set()
  for(const i of h.tools){
    if(i.patch&&typeof i.summary==='string'&&i.summary&&
       receiptActionState(i,h.phase,h.evidence.get(i.id))==='verified')files.add(i.summary)
  }
  return files.size
}

// Local detail only. Do not expose these rows in shared/mobile projection or
// synthetic export. No proof from ambiguous call histories. A specialized
// artifact row is certified only when explicit existing item identity+digest
// match, but the separate specialized verified *item* remains intact.
export function receiptArtifactRows(turn){
  const h=receiptHistory(turn)
  if(!h.valid)return []
  const artifacts=Array.isArray(turn.artifacts)?turn.artifacts:[]
  return artifacts.filter(f=>f&&typeof f.file==='string'&&f.sha256).map(f=>{
    const item=h.byId.get(f.callId)
    let state='unknown'
    if(item&&linked(item,f)&&h.evidence.get(f.callId)===f){
      if(fileWrite(item.tool))state=effectEvidence(item,f)
      else if(f.verified!==false&&effectEvidence(item,f)==='verified'&&validDigest(f.sha256)&&(
        (item.tool==='CreateOffice'&&item.office?.sha256===f.sha256)||
        (item.tool==='CreateVideo'&&item.video?.sha256===f.sha256)))state='verified'
    }
    return {file:f.file,state,...(state==='verified'?{sha256:f.sha256,bytes:f.bytes}:{})}
  })
}
