// Provider routing is per turn. It never grants additional tools.
export function routeOf(chat,turn=chat.turns.at(-1)){
  return chat.phoneHome&&turn?.phoneRoute===1&&!turn.transferred&&
    (turn.companion||turn.timer&&(turn.phonePlan||turn.phoneOrigin))&&turn.sourceProvider||chat.provider
}

export function destinationMatches(chat,cfg){
  if(!chat||chat.archived)return false
  if(chat.provider===cfg.provider&&!cfg.phoneOrigin)return true
  if(!chat.phoneHome||!cfg.remoteOwner||!cfg.phoneOrigin||chat.id!==cfg.chat||chat.project!==cfg.project)return false
  if(!cfg.phonePlan&&!(cfg.provider==='local'&&cfg.weatherCity&&cfg.mode==='read'))return false
  // A different provider may only return to the approved turn in this inbox.
  const source=chat.turns?.find(t=>t.id===cfg.phoneOrigin)
  return !!(source?.companion&&!source.transferred&&!source.borrowed&&source.phoneRoute===1&&
    source.phoneAuto===1&&source.model===cfg.model&&routeOf(chat,source)===cfg.provider)
}

export function homeProfile(chat,id=chat.provider){
  if(id===chat.provider&&chat.options)return chat.options
  return chat.turns.findLast(t=>!t.timer&&!t.transferred&&routeOf(chat,t)===id)
}
