// A separate, explicit scope prevents upgrades from widening older full-access chats.
export function fullConsent(s,project=s.project,provider=s.provider,model=s.models?.[provider],relay=s.relay,local=s.localService){
  return JSON.stringify([project,provider,model,provider==='relay'?relay:null,provider==='local'?local:null,[...(s.folders?.[project]||[])].sort()])
}
