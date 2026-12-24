import {destinationMatches} from './phone-route.mjs'
// A separate, explicit scope prevents upgrades from widening older full-access chats.
// Model choice is not a risk boundary: switching models must not force a fresh
// full-access confirmation. Only the project, platform, relay/local service and
// linked folders describe what the grant actually exposes.
export function fullConsent(s,project=s.project,provider=s.provider,relay=s.relay,local=s.localService){
  return JSON.stringify([project,provider,provider==='relay'?relay:null,provider==='local'?local:null,[...(s.folders?.[project]||[])].sort()])
}

// Record the source of ordinary-document consent, never a full-access token.
export function timerWriteGrant(prefs,cfg,chat){
  if(cfg.mode!=='review'||cfg.weatherCity||cfg.plan||cfg.companion)return
  if(cfg.chat){
    if(chat?.id!==cfg.chat||chat.project!==cfg.project||!destinationMatches(chat,cfg))return
    if(cfg.phoneOrigin){
      if(cfg.phonePlan&&cfg.phoneGrant===true&&(!chat.options||chat.options.mode==='review'&&chat.options.access==='auto'))return 'paired'
      return
    }
    const o=chat.options
    if(cfg.phonePlan&&!o&&cfg.phoneGrant===true)return 'paired'
    if(o?.mode!=='review')return
    if(o.access==='auto')return 'auto'
    if(o.access==='full'&&o.fullGrant===fullConsent(prefs,cfg.project,cfg.provider,cfg.relay,cfg.localService))return 'full'
    if(o.access!=='default')return
  }
  if(prefs.policies?.[cfg.project]?.writes===true)return 'project'
}
export function timerMayWrite(prefs,t,chat){
  if(!t.timer||t.access||!t.policy?.writes||t.project!==chat.project||!destinationMatches(chat,t))return false
  return timerRights(prefs,t,chat).writes
}

// The plan sets a ceiling. A change of authority cannot upgrade a saved plan.
export function timerRights(prefs,cfg,chat){
  const target=cfg.chat?chat:null
  const unavailable=!!cfg.chat&&(!target||target.archived||target.id!==cfg.chat||
    target.project!==cfg.project||!destinationMatches(target,cfg))
  const read=unavailable||!!cfg.weatherCity||cfg.mode!=='review'||target?.options?.mode==='read'
  const source=read?undefined:timerWriteGrant(prefs,cfg,target)
  return {unavailable,read,source,...timerPolicy(cfg,{unavailable,read,source})}
}

// The list and the dispatcher share the same permission labels and precedence.
export function timerPolicy(cfg,target){
  const grant=cfg.timerGrant||'project'
  const saved=cfg.weatherCity?'weather':cfg.mode!=='review'?'read':cfg.policy?.writes===true?'write':'ask'
  const effective=target.unavailable?'blocked':saved==='weather'?saved:target.read?'read':
    saved==='write'&&grant!==target.source?'ask':saved
  return {saved,effective,writes:effective==='write'}
}
