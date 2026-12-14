import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {draftSync} from './draft-sync.mjs'
import {call} from './widgets.jsx'

// Preserve the last mirrored revision when the desktop editor switches
// conversations. A restored buffer with different text remains a local edit.
const mirrors=new WeakMap()

// A keyed editor is remounted for each destination. Late IPC replies cannot
// edit the next thread. The attachment and model pickers remain local.
export function DraftLink({root,thread,value,edit}){
  const [state,set]=useState('')
  const ref=useRef(),local=useRef(value),linked=useRef(false)
  useLayoutEffect(()=>{
    if(local.current===value)return
    local.current=value
    if(linked.current)ref.current?.changed()
  },[value])
  useEffect(()=>{
    function exchange(fields){
      return call('mobileDraft',{root,thread,...fields}).then(reply=>{
        linked.current=!!reply
        return reply
      })
    }
    // The parent restores this editor's local draft in a layout effect.
    const timer=setTimeout(()=>{
      if(!mirrors.has(edit))mirrors.set(edit,new Map())
      const slots=mirrors.get(edit),key=JSON.stringify([root,thread??null])
      const saved=slots.get(key)
      const cache=saved?.base?.text===local.current?saved:{}
      slots.set(key,cache)
      const sync=ref.current=draftSync({
        cache,local:()=>local.current,
        read:()=>exchange({}),put:(text,revision)=>exchange({text,revision}),
        notify:set,apply:text=>{local.current=text;edit(text)}
      })
      sync.poll()
    },80)
    return ()=>{clearTimeout(timer);ref.current?.stop(false);ref.current=null}
  },[root,thread,edit])
  if(!state||state==='saved'&&!value)return null
  return <div data-draft-sync={state} className="fine" style={{display:'flex',gap:10,padding:'3px 8px',alignItems:'center'}} role="status">
    {state==='conflict'?<>两端草稿不同
      <button onClick={()=>ref.current?.resolve(true)}>采用手机草稿</button>
      <button onClick={()=>ref.current?.resolve(false)}>保留电脑草稿</button></>:
      state==='error'?'草稿未同步，请检查敏感内容或长度':state==='saved'?'已同步 · 手机接力':'正在同步草稿…'}
  </div>
}
