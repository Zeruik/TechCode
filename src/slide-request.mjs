// A request can offer a local preview. It never grants file, model or phone access.
// Keep the input grammar intentionally small. Do not guess which name, picture or
// direction was meant, or infer a file from a previous turn.
const numeral='一二三四五六七八九十'
const number=s=>/^\d+$/.test(s)?Number(s):numeral.indexOf(s)+1
const reject='图片不唯一或编号不符。请打开原文件，在「意图锁」中手动点选图片。'
const close={'《':'》','「':'」','“':'”','"':'"',"'":"'"}
const filename=/^(?:[\p{L}\p{N}_-]|[\p{L}\p{N}_-][\p{L}\p{N}_ .-]{0,98}[\p{L}\p{N}_-])\.pptx$/iu
// Parse the complete filename in its clause. Searching for a matching suffix
// could open "Draft.pptx" for "Annual Draft.pptx", or use the requested copy.
function sourceAndInstruction(text){
  const first=text.search(/\.pptx/iu)
  const end=first+5
  const lead=text.slice(0,first)
  const left=1+Math.max(...[...'，,。；;'].map(c=>lead.lastIndexOf(c)))
  const clause=text.slice(left,end).trimStart()
  const prefix=/^(?:(?:请帮我|请|麻烦|帮我)\s*)?(?:(?:把|将|修改|打开|处理)\s*)?(?:项目(?:根目录|目录)?(?:[里下中]的?|的)\s*)?/u
  const content=clause.replace(prefix,'')
  const quote=close[content[0]]
  const name=quote?content.slice(1):content
  if(!filename.test(name)||quote&&text[end]!==quote||!quote&&(
    /\s|另存|保存|导出|输出|写入|新建|副本|存为|创建|生成|备份|拷贝|复制|改名|名为|命名|另起|不要|别用/u.test(name)))return null
  const next=end+(quote?1:0)
  if(!quote&&text[next]&&!/[的第 ，,。；;]/u.test(text[next]))return null
  let rest=text.slice(next)
  if(/\.pptx/iu.test(rest)){
    const copy=rest.match(/另存(?:为|成)?\s*([《「“"']?)([\p{L}\p{N}_. -]{1,100}\.pptx)([》」”"']?)(?=$|[ ，,。；;])/iu)
    if(!copy||!filename.test(copy[2])||(close[copy[1]]||'')!==copy[3]||
      !copy[1]&&/\s/u.test(copy[2])||copy[2].toLowerCase()===name.toLowerCase())return null
    rest=rest.replace(copy[0],'')
    if(/\.pptx/iu.test(rest))return null
  }
  return {name,body:text.slice(0,left)+rest}
}
export function slideProposal(c){
  if(!c?.project||c.chatOnly||c.timer||c.worker||c.plan||c.goal||c.editor||c.retryOf||c.borrowed||
      c.media?.length||c.mediaInput?.length||c.files?.length||c.inserts?.length||c.hasInserts?.()||
      typeof c.prompt!=='string'||c.prompt.length>480)return null
  const text=c.prompt.trim()
  if(!/\.pptx/iu.test(text)||!/(?:图[片像]?|照片)/u.test(text)||
    !/(?:[左右上下]\s*移|移[动到]?\s*[左右上下])/u.test(text)||
    /[\/\\\p{Cc}\p{Cf}:：]|[.]{2}|假设|举例|如何|怎么|例如|翻译|解释|如果|不要移|别移|(?:不要|别|不可|不能|无需|不必|不|勿)\s*(?:向|往)?\s*[左右上下]\s*移|禁止|取消|不移动|不要向|不允许|缩放|旋转|删除|换图|替换/iu.test(text))return null
  const input=sourceAndInstruction(text)
  const q=(input?.body??text).replace(/\s/g,'')
  const pages=[...q.matchAll(/第([1-9]\d{0,2}|[一二三四五六七八九十])(?:页|张幻灯片)/gu)]
  const ids=[...q.matchAll(/(?:对象|图片|图)?(?:ID|编号|#)[为是#]?([1-9]\d{0,9})(?!\d)/giu)]
  const ranks=[...q.matchAll(/第([1-9]\d?|[一二三四五六七八九十])(?:张|幅|个)(?:图[像片]?|照片)/gu)]
  const shifts=[...q.matchAll(/([左右上下])移(?:动)?(\d{1,3}(?:\.\d{1,3})?)(?:毫米|mm)/giu)]
  if(pages.length!==1||ids.length>1||ranks.length>1||shifts.length!==1||Number(shifts[0][2])<=0||
    (q.match(/[左右上下]移/g)||[]).length!==1||/第[\d一二三四五六七八九十]+(?:页|张|幅)?(?:和|及|、|到|至|[-~])(?:第)?[\d一二三四五六七八九十]|(?:ID|编号|#)\d+(?:和|、|及|,|，)\d+|所有图|全部图|两张|多张|每张|都移/iu.test(q))return null
  if(!input)return {needsSource:true}
  return {name:input.name,page:number(pages[0][1]),id:ids[0]?.[1],rank:ranks.length?number(ranks[0][1]):undefined,
    instruction:shifts[0][1]+'移'+shifts[0][2]+'毫米'}
}
export function slideRequest(c){
  const proposal=slideProposal(c)
  return proposal?.needsSource?null:proposal
}
export function slideTarget(view,req){
  const pictures=view.items.filter(row=>row.kind==='picture')
  const matches=pictures.filter((row,i)=>(!req.id||row.key.split('/')[1]===req.id)&&(!req.rank||i===req.rank-1))
  if(view.type!=='pptx'||view.page!==req.page||matches.length!==1||matches[0].edit!=='move')throw Error(reject)
  return matches[0].key
}
