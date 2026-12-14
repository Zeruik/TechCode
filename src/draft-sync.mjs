// One text slot per project/thread. Compare versions before replacing either
// editor. Only an explicit choice resolves divergent edits.
export function draftSync({read,put,local,apply,notify,blocked=()=>false,cache={},writeId}){
  let base=cache.base,conflict,working=false,stopped=false,edited=false,timer
  const remember=value=>{base=cache.base=value;delete cache.draftWrite}
  async function tick(flush=false){
    clearTimeout(timer)
    if(working||conflict||stopped)return
    if(blocked()){
      if(!flush)timer=setTimeout(tick,700)
      return
    }
    working=true
    try{
      const sent=local()
      const writing=!!base&&sent!==base.text
      if(writing&&writeId)cache.draftWrite=writeId()
      const reply=await (writing?put(sent,base.revision,cache.draftWrite):read())
      if(stopped||blocked())return
      if(!reply){notify('');return}
      if(reply.text===local()||writing&&!reply.conflict&&reply.text===sent){
        remember(reply)
      }else if(!base&&local()===''||base&&local()===base.text){
        remember(reply);apply(reply.text)
      }else if(!base&&!reply.text&&(edited||!sent||reply.revision==='empty')||reply.revision===base?.revision){
        remember(reply)
      }else{
        conflict=reply;notify('conflict');return
      }
      notify(local()===base.text?'saved':'pending')
    }catch{if(!stopped)notify('error')}
    finally{
      working=false
      if(!stopped&&!conflict)timer=setTimeout(tick,blocked()||base&&local()!==base.text?700:2300)
    }
  }
  return {
    poll:tick,
    // Snapshot only identifiers, never another copy of the draft. A write
    // may already have reached the host even when its reply hasn't arrived.
    receipt(){
      return {draftRevision:base?.revision??'empty',...(cache.draftWrite?{draftWrite:cache.draftWrite}:{})}
    },
    changed(){
      if(stopped||conflict)return
      edited=true
      notify('pending')
      clearTimeout(timer);timer=setTimeout(tick,340)
    },
    resolve(useRemote){
      if(stopped||!conflict)return
      remember(conflict);conflict=null
      if(useRemote)apply(base.text)
      tick()
    },
    stop(flush=true){
      if(stopped)return
      if(flush&&base&&local()!==base.text)void tick(true)
      stopped=true;clearTimeout(timer)
    }
  }
}
