import {points,validResult} from './logic-points.mjs'

// Data-only evaluator. There is no eval, JS bytecode, property lookup by user
// key or callback into application code. Only primitive arguments cross here.
const stop=()=>{throw Error('补丁超出计算限制或返回了无效结果。')}
const string=v=>typeof v==='string'?v:stop()
const number=v=>typeof v==='number'&&Number.isSafeInteger(v)?v:stop()
const bool=v=>typeof v==='boolean'?v:stop()
export function evaluateLogic(id,tree,args){
  const registers=[...args]
  let fuel=384,chars=65536
  function bound(value){
    if(typeof value==='string'&&(value.length>2048||(chars-=value.length)<0))stop()
    if(typeof value==='number'&&(!Number.isSafeInteger(value)||Math.abs(value)>1000000))stop()
    return value
  }
  for(const arg of args)bound(string(arg))
  function expr(n){
    if(--fuel<=0)stop()
    const [op,a,b,c]=n
    if(op==='lit')return a
    if(op==='var')return registers[a]
    if(op==='cond')return expr(bool(expr(a))?b:c)
    const x=expr(a)
    if(op==='!')return !x
    if(op==='neg')return -number(x)
    if(op==='len')return Array.isArray(x)?x.length:string(x).length
    if(op==='&&')return x&&expr(b)
    if(op==='||')return x||expr(b)
    if(op==='every'||op==='some'){
      if(!Array.isArray(x))stop()
      for(const word of x){
        registers[b]=word
        if(bool(expr(c))===(op==='some'))return op==='some'
      }
      return op==='every'
    }
    const y=b?expr(b):undefined,z=c?expr(c):undefined
    switch(op){
      case '===':return x===y
      case '!==':return x!==y
      case '<':return number(x)<number(y)
      case '>':return number(x)>number(y)
      case '<=':return number(x)<=number(y)
      case '>=':return number(x)>=number(y)
      case '-':return bound(number(x)-number(y))
      case '+':return bound(typeof x==='number'?number(x)+number(y):string(x)+string(y))
    }
    if(Array.isArray(x)){
      if(op==='includes')return x.includes(string(y))
      if(op==='join'){
        if(string(y).length>8)stop()
        return bound(x.join(y))
      }
      stop()
    }
    bound(string(x))
    switch(op){
      case 'trim':return bound(x.trim())
      case 'toLowerCase':return bound(x.toLowerCase())
      case 'toUpperCase':return bound(x.toUpperCase())
      case 'normalize':return bound(x.normalize(y===undefined?'NFC':string(y)))
      case 'includes':return x.includes(string(y))
      case 'indexOf':return x.indexOf(string(y))
      case 'lastIndexOf':return x.lastIndexOf(string(y))
      case 'startsWith':return x.startsWith(string(y))
      case 'endsWith':return x.endsWith(string(y))
      case 'slice':return bound(x.slice(number(y),z===undefined?z:number(z)))
      case 'replace':
      case 'replaceAll':{
        if(!string(y)||string(z).includes('$')||z.length>24)stop()
        return bound(op==='replaceAll'?x.replaceAll(y,z):x.replace(y,z))
      }
      case 'split':{
        const parts=x.split(string(y),65)
        if(parts.length>64)stop()
        return parts
      }
    }
    stop()
  }
  function block(lines){
    for(const [op,a,b,c] of lines){
      if(--fuel<=0)stop()
      if(op==='bind'){registers[a]=expr(b);continue}
      if(op==='return')return expr(a)
      if(op!=='if')stop()
      const result=block(bool(expr(a))?b:c)
      if(result!==undefined)return result
    }
  }
  const value=block(tree)
  if(!validResult(id,args,value))stop()
  return value
}

let programs=new Map()
export function activateLogic(rows){
  programs=new Map((rows||[]).filter(r=>Object.hasOwn(points,r.id)).map(r=>[r.id,r.tree]))
}
export const logicKey=id=>programs.get(id)
export function logic(id,...args){
  const tree=programs.get(id)
  if(tree&&points[id].kind==='match'&&args[1]==='')return true
  if(tree)try{return evaluateLogic(id,tree,args)}catch{/* Use the original for unsupported input. */}
  return points[id].base(...args)
}
