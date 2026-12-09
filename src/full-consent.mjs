// A separate, explicit scope prevents upgrades from widening older full-access chats.
// Model choice is not a risk boundary: switching models must not force a fresh
// full-access confirmation. Only the project, platform, relay/local service and
// linked folders describe what the grant actually exposes.
export function fullConsent(s,project=s.project,provider=s.provider,relay=s.relay,local=s.localService){
  return JSON.stringify([project,provider,provider==='relay'?relay:null,provider==='local'?local:null,[...(s.folders?.[project]||[])].sort()])
}
