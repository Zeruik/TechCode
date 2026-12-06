import {hasSecret} from './providers.mjs'

const common=new Set('an the to this is of on in by with as any use and for from are can skill using 帮我 我的 希望 可以 使用 需要 一个 这个 进行 技能 请帮 任务 已经 以及'.split(' '))
const aliases=['表格 spreadsheet spreadsheets xlsx excel','文档 docs docx word documents','幻灯 ppt pptx slides presentation','图片 image images','测试 tests testing test','论文 paper papers']
const canonical=new Map(aliases.flatMap(s=>s.split(' ').map(term=>[term,s])))
function terms(s){
  const out=new Set()
  const add=t=>{if(!common.has(t))out.add(canonical.get(t)||t)}
  for(const [word] of s.normalize('NFKC').toLowerCase().matchAll(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{Letter}\p{Mark}\d+#])+/gu)){
    if(word.length<2||common.has(word))continue
    if(/^\p{Script=Han}/u.test(word))for(let i=1;i<word.length;i++)add(word.slice(i-1,i+1))
    else if(/\p{Letter}/u.test(word))add(word)
  }
  return out
}
const count=n=>Number.isSafeInteger(n)&&n>0?n:0

// Rank only relevant, enabled skills. History is an optional, bounded boost.
export function suggestSkills(rows,input,stats={},limit=4){
  if(typeof input!=='string'||hasSecret(input))return []
  const q=terms(input.slice(0,2400))
  if(!q.size)return []
  const matches=[],freq=new Map()
  for(const r of rows){
    if(r.kind!=='skill'||r.reason||!r.id||hasSecret(r.name)||hasSecret(r.description))continue
    const name=terms(r.name),all=new Set([...name,...terms(r.description||'')])
    const hit=[...all].filter(t=>q.has(t))
    if(!hit.length)continue
    matches.push({r,name,hit})
    for(const t of hit)freq.set(t,(freq.get(t)||0)+1)
  }
  const ranked=matches.map(({r,name,hit})=>{
    const stat=stats?.[r.id],uses=count(stat?.uses),accepted=count(stat?.accepted)
    const bonus=Math.min(.9,.1*Math.log1p(uses)+.25*Math.log1p(accepted))
    let score=bonus
    for(const t of hit)score+=(name.has(t)?3:1)*(1+Math.log(matches.length/freq.get(t)))
    const reason=(hit.some(t=>name.has(t))?'名称匹配':'适用场景匹配')+(accepted?' · 曾用于已验收任务':uses?' · 曾引用':'')
    return {score,row:{id:r.id,name:r.name,description:r.description||'',reason}}
  })
  return ranked.sort((a,b)=>b.score-a.score).slice(0,Math.min(10,count(limit))).map(x=>x.row)
}
