// One text slot per project/thread. Compare versions before replacing either
// editor. Only an explicit choice resolves divergent edits.
export function draftSync({read,put,local,privateDraft=()=>false,apply,notify,blocked=()=>false,cache={},writeId}){
  const same=(value,text=local(),hidden=privateDraft())=>value?.text===text&&(!text||!!value.omitMemory===!!hidden)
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
      const sent=local(),hidden=!!sent&&privateDraft()
      const writing=!!base&&!same(base,sent,hidden)
      if(writing&&writeId)cache.draftWrite=writeId()
      const reply=await (writing?put(sent,base.revision,cache.draftWrite,hidden):read())
      if(stopped||blocked())return
      if(!reply){notify('');return}
      if(same(reply)||writing&&!reply.conflict&&same(reply,sent,hidden)){
        remember(reply)
      }else if(!base&&local()===''||base&&same(base)){
        remember(reply);apply(reply.text,!!reply.omitMemory)
      }else if(!base&&!reply.text&&(edited||!sent||reply.revision==='empty')||reply.revision===base?.revision){
        remember(reply)
      }else{
        conflict=reply;notify('conflict');return
      }
      notify(same(base)?'saved':'pending')
    }catch{if(!stopped)notify('error')}
    finally{
      working=false
      if(!stopped&&!conflict)timer=setTimeout(tick,blocked()||base&&!same(base)?700:2300)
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
      if(useRemote)apply(base.text,!!base.omitMemory)
      tick()
    },
    stop(flush=true){
      if(stopped)return
      if(flush&&base&&!same(base))void tick(true)
      stopped=true;clearTimeout(timer)
    }
  }
}
