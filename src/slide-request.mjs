// A request can offer a local preview. It never grants file, model or phone access.
// Keep the input grammar intentionally small. Do not guess which name, picture or
// direction was meant, or infer a file from a previous turn.
const numeral='一二三四五六七八九十'
const number=s=>/^\d+$/.test(s)?Number(s):numeral.indexOf(s)+1
const reject='图片不唯一或编号不符。请打开原文件，在「意图锁」中手动点选图片。'
export function slideRequest(c){
  if(!c?.project||c.chatOnly||c.timer||c.worker||c.plan||c.goal||c.editor||c.retryOf||c.borrowed||
      c.media?.length||c.mediaInput?.length||c.files?.length||c.inserts?.length||c.hasInserts?.()||
      typeof c.prompt!=='string'||c.prompt.length>480)return null
  const text=c.prompt.trim()
  if(!/\.pptx/iu.test(text)||!/(?:图[片像]?|照片)/u.test(text)||
    !/(?:[左右上下]\s*移|移[动到]?\s*[左右上下])/u.test(text)||
    /[\/\\\p{Cc}\p{Cf}:：]|[.]{2}|假设|举例|如何|怎么|例如|翻译|解释|如果|不要移|别移|禁止|取消|不移动|不要向|不允许|缩放|旋转|删除|换图|替换/iu.test(text))return null
  // Basename only. A second file may be *mentioned* as a proposed copy,
  // but output naming is always left to the existing collision-safe publisher.
  const source=text.match(/(?:^|[《「“"' ，,。；;])(?:请|麻烦|帮我|请帮我)?(?:把|将|修改|打开|处理)?(?:项目(?:根目录|目录)?[里下中的]+)?([\p{L}\p{N}_-]{1,100}\.pptx)(?=$|[的第 ，,。；;》」”"'])/iu)
  if(!source)return null
  const name=source[1]
  const rest=text.slice(source.index+source[0].length)
  if(/\.pptx/iu.test(text.slice(0,source.index)))return null
  if(/\.pptx/iu.test(rest)&&!/另存(?:为|成)?\s*[《「“"']?[\p{L}\p{N}_-]{1,100}\.pptx/iu.test(rest)||
    (text.match(/\.pptx/giu)||[]).length>2)return null
  const q=text.replace(/\s/g,'')
  const pages=[...q.matchAll(/第([1-9]\d{0,2}|[一二三四五六七八九十])(?:页|张幻灯片)/gu)]
  const ids=[...q.matchAll(/(?:对象|图片|图)?(?:ID|编号|#)[为是#]?([1-9]\d{0,9})(?!\d)/giu)]
  const ranks=[...q.matchAll(/第([1-9]\d?|[一二三四五六七八九十])(?:张|幅|个)(?:图[像片]?|照片)/gu)]
  const shifts=[...q.matchAll(/([左右上下])移(?:动)?(\d{1,3}(?:\.\d{1,3})?)(?:毫米|mm)/giu)]
  if(pages.length!==1||ids.length>1||ranks.length>1||shifts.length!==1||Number(shifts[0][2])<=0||
    (q.match(/[左右上下]移/g)||[]).length!==1||/第[\d一二三四五六七八九十]+(?:页|张|幅)?(?:和|及|、|到|至|[-~])(?:第)?[\d一二三四五六七八九十]|(?:ID|编号|#)\d+(?:和|、|及|,|，)\d+|所有图|全部图|两张|多张|每张|都移/iu.test(q))return null
  return {name,page:number(pages[0][1]),id:ids[0]?.[1],rank:ranks.length?number(ranks[0][1]):undefined,
    instruction:shifts[0][1]+'移'+shifts[0][2]+'毫米'}
}
export function slideTarget(view,req){
  const pictures=view.items.filter(row=>row.kind==='picture')
  const matches=pictures.filter((row,i)=>(!req.id||row.key.split('/')[1]===req.id)&&(!req.rank||i===req.rank-1))
  if(view.type!=='pptx'||view.page!==req.page||matches.length!==1||matches[0].edit!=='move')throw Error(reject)
  return matches[0].key
}
