// One text slot per project/thread. Compare versions before replacing either
// editor. Only an explicit choice resolves divergent edits.
export function draftSync({read,put,local,apply,notify,blocked=()=>false,cache={}}){
  let base=cache.base,conflict,working=false,stopped=false,timer
  const remember=value=>{base=cache.base=value}
  async function tick(flush=false){
    clearTimeout(timer)
    if(working||conflict||blocked()||stopped&&!flush)return
    working=true
    try{
      const sent=local()
      const writing=!!base&&sent!==base.text
      const reply=await (writing?put(sent,base.revision):read())
      if(stopped||blocked())return
      if(!reply){notify('');return}
      if(reply.text===local()||writing&&!reply.conflict&&reply.text===sent){
        remember(reply)
      }else if(!base&&local()===''||base&&local()===base.text){
        remember(reply);apply(reply.text)
      }else if(!base&&!reply.text&&reply.revision==='empty'||reply.revision===base?.revision){
        remember(reply)
      }else{
        conflict=reply;notify('conflict');return
      }
      notify(local()===base.text?'saved':'pending')
    }catch{if(!stopped)notify('error')}
    finally{
      working=false
      if(!stopped&&!conflict&&!blocked())timer=setTimeout(tick,base&&local()!==base.text?700:2300)
    }
  }
  return {
    poll:tick,
    changed(){
      if(stopped||conflict)return
      notify('pending')
      clearTimeout(timer);timer=setTimeout(tick,340)
    },
    resolve(useRemote){
      if(!conflict)return
      remember(conflict);conflict=null
      if(useRemote)apply(base.text)
      tick()
    },
    stop(flush=true){
      if(flush&&base&&local()!==base.text)void tick(true)
      stopped=true;clearTimeout(timer)
    }
  }
}
