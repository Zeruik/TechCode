// A 2.9.1 installation may have a private endpoint already enrolled.
// Retain that choice until the owner actually confirms a different channel.
export function preferredRelay({mobileRelay,mobileAutomatic}={}){
  return {address:mobileRelay||'',custom:!!mobileRelay&&mobileAutomatic!==true}
}

export function confirmedRelay({state,origin,automatic},remember){
  if(state!=='online')return null
  // Keep the dedicated address editable, even when automatic is preferred.
  if(automatic)return {mobileAutomatic:true}
  return remember?{mobileRelay:origin,mobileAutomatic:false}:{mobileRelay:'',mobileAutomatic:true}
}
