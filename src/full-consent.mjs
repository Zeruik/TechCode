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
    if(chat?.id!==cfg.chat||chat.project!==cfg.project||chat.provider!==cfg.provider||chat.archived)return
    const o=chat.options
    if(o?.mode!=='review')return
    if(o.access==='auto')return 'auto'
    if(o.access==='full'&&o.fullGrant===fullConsent(prefs,cfg.project,cfg.provider,cfg.relay,cfg.localService))return 'full'
    if(o.access!=='default')return
  }
  if(prefs.policies?.[cfg.project]?.writes===true)return 'project'
}
export function timerMayWrite(prefs,t,chat){
  if(!t.timer||!t.policy?.writes||t.project!==chat.project||t.provider!==chat.provider)return false
  return !!t.timerGrant&&timerWriteGrant(prefs,t,chat)===t.timerGrant
}
