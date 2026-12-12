const names=new Map([['TextStats','techcode-text-stats'],['JsonCheck','techcode-json-check']])
export function localCheckEnabled(c,tool){
  if(!names.has(tool)||c.plan||c.timer||c.worker||!c.skillCatalog||!c.skillOptions)return false
  const row=c.skillCatalog(c).find(r=>r.builtin&&r.kind==='skill'&&!r.reason&&r.name===names.get(tool))
  if(!row||!c.skills?.some(s=>s.id===row.id))return false
  const opt=c.skillOptions(c,row)
  return !!(opt?.enabled&&opt.permitted)
}
export function localCheck(tool,text){
  if(typeof text!=='string'||text.length>150000)throw Error('请提供不超过 150000 字符的原文。')
  if(tool==='TextStats'){
    const normalized=text.replace(/\r\n?/g,'\n')
    return JSON.stringify({characters:[...normalized].length,nonWhitespace:[...normalized.replace(/\s/g,'')].length,
      han:(text.match(/\p{Script=Han}/gu)||[]).length,englishWords:(text.match(/[A-Za-z]+(?:['’][a-zA-Z]+)*/g)||[]).length,
      lines:normalized?normalized.split('\n').length:0,paragraphs:normalized.trim()?normalized.trim().split(/\n[ \t\n]*\n/).length:0})
  }
  if(tool!=='JsonCheck')throw Error('未知检查。')
  try{
    const v=JSON.parse(text)
    return JSON.stringify({valid:true,root:v===null?'null':Array.isArray(v)?'array':typeof v})
  }catch(error){
    // Do not echo native parser messages: they may include input fragments.
    const m=/position (\d+)/.exec(error.message)
    if(!m&&!/unexpected end/i.test(error.message))return JSON.stringify({valid:false})
    const lines=text.slice(0,m?Number(m[1]):text.length).split(/\r\n?|\n/)
    return JSON.stringify({valid:false,line:lines.length,column:lines.at(-1).length+1})
  }
}
