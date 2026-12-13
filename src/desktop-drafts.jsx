import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {draftSync} from './draft-sync.mjs'
import {call} from './widgets.jsx'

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
    const sync=ref.current=draftSync({
      local:()=>local.current,
      read:()=>exchange({}),put:(text,revision)=>exchange({text,revision}),
      notify:set,apply:text=>{local.current=text;edit(text)}
    })
    // The parent restores this editor's local draft in a layout effect.
    const timer=setTimeout(()=>sync.poll(),80)
    return ()=>{clearTimeout(timer);sync.stop(false)}
  },[root,thread])
  if(!state||state==='saved'&&!value)return null
  return <div className="fine" style={{display:'flex',gap:10,padding:'3px 8px',alignItems:'center'}} role="status">
    {state==='conflict'?<>两端草稿不同
      <button onClick={()=>ref.current?.resolve(true)}>采用手机草稿</button>
      <button onClick={()=>ref.current?.resolve(false)}>保留电脑草稿</button></>:
      state==='error'?'草稿未同步，请检查敏感内容或长度':state==='saved'?'已同步 · 手机接力':'正在同步草稿…'}
  </div>
}
