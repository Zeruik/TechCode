// One lease lasts at most one turn. Neither observing, approving nor typing
// renews it. A monotonic deadline also limits clock rollback.
import {randomUUID} from 'node:crypto'

export const expired='协作授权已到期。请重新选择窗口，用新的观察结果继续。'
export const changedView='窗口观察已过期，请重新查看目标。没有再次发送操作。'
export const unverified='操作已交给窗口助手，结果尚未确认。请先检查目标，不要重复执行。'
export const durations=Object.freeze([1,3,5])
export const viewLifetime=30000

export function controlLease(minutes=3,now=Date.now,tick=()=>performance.now()){
  if(!durations.includes(minutes))throw Error('请重新选择本轮共享时长。')
  const id=randomUUID(),ttl=minutes*60000,expires=now()+ttl,limit=tick()+ttl
  let serial=0,revoked=false,observation,submitted=false,inflight
  const left=()=>revoked?0:Math.max(0,Math.min(expires-now(),limit-tick()))
  function valid(){
    if(!left()){
      revoked=true
      throw Error(expired)
    }
  }
  function checkView(view,window){
    valid()
    if(!view||view!==observation||window!==view.window||view.expires<=now()||view.limit<=tick())throw Error(changedView)
  }
  return {
    id,expires,minutes,left,valid,
    get submitted(){return submitted},
    get observation(){return observation},
    checkView,
    begin(target,reading,view,sideEffect){
      valid()
      if(!reading)checkView(view,target)
      observation=undefined
      submitted=sideEffect
      const sequence=++serial
      return inflight=Object.freeze({lease:id,sequence,remaining:Math.ceil(left()),window:target})
    },
    finish(stamp,observed=false){
      valid()
      if(!stamp||stamp!==inflight)throw Error(changedView)
      inflight=undefined
      submitted=false
      if(observed)observation=Object.freeze({window:stamp.window,sequence:serial,
        expires:now()+viewLifetime,limit:tick()+viewLifetime})
    },
    revoke(){
      revoked=true
      inflight=undefined
      observation=undefined
    }
  }
}
