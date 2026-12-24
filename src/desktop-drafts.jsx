import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {draftSync} from './draft-sync.mjs'
import {call} from './widgets.jsx'

// Preserve the last mirrored revision when the desktop editor switches
// conversations. A restored buffer with different text remains a local edit.
const mirrors=new WeakMap()

// A keyed editor is remounted for each destination. Late IPC replies cannot
// edit the next thread. The attachment and model pickers remain local.
export function DraftLink({root,thread,value,edit,owner=edit,omitMemory,hide}){
  const [{state,revision},set]=useState({state:''})
  const ref=useRef(),hidden=useRef(omitMemory),local=useRef(value),linked=useRef(false)
  useLayoutEffect(()=>{
    if(local.current===value&&hidden.current===omitMemory)return
    set(old=>old.revision?{state:'pending'}:old)
    hidden.current=omitMemory
    local.current=value
    if(linked.current)ref.current?.changed()
  },[value,omitMemory])
  useEffect(()=>{
    function exchange(fields){
      return call('mobileDraft',{root,thread,...fields}).then(reply=>{
        linked.current=!!reply
        return reply
      })
    }
    // Keep the mirror registry stable while the destination's edit callback changes.
    const timer=setTimeout(()=>{
      if(!mirrors.has(owner))mirrors.set(owner,new Map())
      const slots=mirrors.get(owner),key=JSON.stringify([root,thread??null])
      const saved=slots.get(key)
      const cache=saved?.base?.text===local.current&&!!saved.base.omitMemory===!!hidden.current?saved:{}
      slots.set(key,cache)
      const sync=ref.current=draftSync({
        cache,privateDraft:()=>hidden.current,local:()=>local.current,
        read:()=>exchange({}),put:(text,revision,_,omitMemory)=>exchange({text,revision,omitMemory}),
        notify:state=>{
          const b=cache.base
          const exact=state==='saved'&&b?.persistent&&b.text&&b.text===local.current&&!!b.omitMemory===!!hidden.current
          const revision=exact?b.revision:undefined
          set(old=>old.state===state&&old.revision===revision?old:{state,revision})
        },
        apply:(text,priv)=>{local.current=text;hidden.current=priv;edit(text);hide(priv)}
      })
      sync.poll()
    },80)
    return ()=>{clearTimeout(timer);ref.current?.stop(false);ref.current=null}
  },[root,thread,owner,edit,hide])
  if(!state||state==='saved'&&!value)return null
  return <div data-draft-sync={state} data-draft-revision={revision} className="fine" style={{display:'flex',gap:10,padding:'3px 8px',alignItems:'center'}} role="status">
    {state==='conflict'?<>两端草稿不同
      <button onClick={()=>ref.current?.resolve(true)}>采用手机草稿</button>
      <button onClick={()=>ref.current?.resolve(false)}>保留电脑草稿</button></>:
      state==='error'?'草稿未同步，请检查敏感内容或长度':state==='saved'?'已同步 · 手机接力':'正在同步草稿…'}
  </div>
}
