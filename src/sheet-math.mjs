// Restricted worksheet what-if calculations. No workbook code, external
// references or formula caches enter this interpreter. Unknown inputs stay
// unknown. These estimates never become stored formula results.
import {ensure} from './office-parts.mjs'

const address=/^([A-Z]{1,3})([1-9]\d{0,6})$/
export function coord(s){
  const m=address.exec(s)
  ensure(m&&+m[2]<=1048576)
  const col=[...m[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)
  ensure(col<=16384)
  return [col,+m[2]]
}

export function plainNumber(s){
  return typeof s==='string'&&s.length<=25&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)&&
    s.replace(/[-.]/g,'').length<=15&&!Object.is(Number(s),-0)
}

// Compile one grammar for dependency checks and estimates. A range is
// recorded by its two corners; never expand a rectangle during validation.
export function formulaRefs(raw){
  const s=raw.trim().toUpperCase()
  ensure(s.length>0&&s.length<=240&&/^[A-Z0-9$:.+*/()\- ]+$/.test(s))
  const terms=s.match(/SUM\(|\$?[A-Z]{1,3}\$?[1-9]\d{0,6}|\d+(?:\.\d+)?|[():+*/-]/g)
  ensure(terms&&terms.join('')===s.replaceAll(' ','')&&terms.length<=80)
  const areas=[]
  let i=0
  const operators={'+':(a,b)=>a+b,'-':(a,b)=>a-b,'*':(a,b)=>a*b,'/':(a,b)=>a/b}
  function atom(){
    const negative=terms[i]==='-'
    if(negative)i++
    const a=terms[i++]
    let f
    if(a==='('){
      f=expr()
      ensure(terms[i++]===')')
    }else if(a==='SUM('){
      const start=coord(terms[i++]?.replaceAll('$',''))
      ensure(terms[i++]===':')
      const end=coord(terms[i++]?.replaceAll('$',''))
      ensure(terms[i++]===')'&&start[0]<=end[0]&&start[1]<=end[1])
      areas.push([start,end])
      f=read=>{
        if((end[0]-start[0]+1)*(end[1]-start[1]+1)>12000)return NaN
        let sum=0
        for(let y=start[1];y<=end[1];y++)for(let x=start[0];x<=end[0];x++){
          sum+=read(x,y)
          if(!Number.isFinite(sum))return NaN
        }
        return sum
      }
    }else if(/^\d+(?:\.\d+)?$/.test(a)){
      f=()=>plainNumber(a)?Number(a):NaN
    }else{
      const c=coord(a?.replaceAll('$',''))
      areas.push([c,c])
      f=read=>read(...c)
    }
    return negative?read=>-f(read):f
  }
  function sequence(operand,ops){
    let next=operand()
    while(ops.includes(terms[i])){
      const left=next,combine=operators[terms[i++]],right=operand()
      next=read=>{
        const a=left(read),b=right(read)
        return Number.isFinite(a)&&Number.isFinite(b)?combine(a,b):NaN
      }
    }
    return next
  }
  const product=()=>sequence(atom,['*','/'])
  const expr=()=>sequence(product,['+','-'])
  const estimate=expr()
  ensure(i===terms.length)
  const contains=([x,y])=>areas.some(([[x1,y1],[x2,y2]])=>x>=x1&&x<=x2&&y>=y1&&y<=y2)
  return Object.assign(contains,{estimate})
}

export function trialValues(doc,input,candidate,affected){
  function calculate(value){
    const values=new Map(doc.inputs)
    for(const cell of doc.catalog)values.set(cell.related.point.join(','),cell.related.reads)
    values.set(input.related.point.join(','),value)
    let budget=32000
    function read(x,y){
      if(--budget<0)return NaN
      const key=x+','+y,entry=values.get(key)
      if(typeof entry!=='function')return entry??NaN
      values.set(key,NaN) // Guard cycles while evaluating a referenced formula.
      const n=entry.estimate(read)
      values.set(key,n)
      return n
    }
    return point=>{
      const n=read(...point)
      return Number.isFinite(n)&&Math.abs(n)<1e15?Number(n.toPrecision(15)):null
    }
  }
  const before=calculate(input.edit==='number'?Number(input.text):input.related.reads)
  const after=calculate(candidate)
  return [...affected].filter(r=>r.edit==='formula').map(({name,related:{point}})=>
    ({name,before:before(point),after:after(point)}))
}
