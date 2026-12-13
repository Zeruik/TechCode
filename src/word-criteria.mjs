import {pdfPage} from './attachments.mjs'
import {browserUrl,requestedBrowserUrl,singleBrowserSource} from './browser.search.mjs'
import {hasSecret} from './providers.mjs'

// Hard checks only for literal, unambiguous constraints. A request for a
// section, an example, a range or a translation is not an exact body count.
export function wordCriteria(c){
  const p=c.prompt||''
  if(c.mode!=='review'||c.plan||c.worker||c.timer||c.companion||c.retryNotes||c.goal?.previous||
    /如果|怎么|如何|(?:不要|暂不|不必|禁止|无需|等我|等确认|先讨论).{0,12}(?:制作|创建|新建|生成|保存|写|Word|文档)|逐字|原样|分章|\.pptx|\.xlsx|\/(?:分工|team|合并Word|plan)/iu.test(p)||
    !/(?:制作|创建|新建|生成|导出|整理(?:成|到|进)|保存为|写入|做(?:个|一份)?)\s*(?:一份|一个|一篇|新的)?\s*(?:Word\b|Word[文稿报告]|[^\s，。、；]{1,70}\.docx\b)/iu.test(p))return null
  const groups=[...p.matchAll(/(?:^|[，,。；;！!\n])\s*(?:全文|总共|要求)?\s*分(?:为|成)?\s*(两|[一二三四五六七八九十]|[1-9]\d{0,2})\s*段(?:落)?(?!左右|以上|以下|到|至|或)/gu)]
  const raw=groups.length===1&&groups[0][1]
  const count=raw?(raw==='两'?2:Number(raw)||'零一二三四五六七八九十'.indexOf(raw)):0
  const requireCode=/(?:PDF|附件).{0,32}(?:编号|复验码|序列号)/iu.test(p)&&
    /(?:分.{1,5}段写|写入|列出|正文|收录|包含|保留|记录).{0,55}(?:编号|复验码|序列号)/u.test(p)&&
    !/(?:省略|不要|避免|无需|排除|隐去).{0,16}(?:编号|复验码|序列号)/u.test(p)
  let page,source,title
  if(requireCode)try{page=pdfPage(p)}catch{}
  if(/网页标题|页面标题/u.test(p)&&!/(?:自拟|翻译|不要|不写|省略).{0,15}标题/u.test(p)){
    try{
      const url=browserUrl(requestedBrowserUrl(undefined,p))
      if(singleBrowserSource(p,url)&&!hasSecret(url))source=url
    }catch{}
  }
  if(!count&&!source&&!page)return null
  const fail=message=>{const err=Error('未写入 Word。'+message);err.code='WORD_CRITERIA';throw err}
  const separate=count===2&&!!page&&!!source&&!/同一段|放在一起|结论|附录|前言|另加|摘要|译文/u.test(p)
  const guidance=separate?'每项来源单独成段。网页一段写原始标题和网址，PDF 一段写页码和读到的实际编号。不得用“核对完成”等状态充当正文。':''
  return {count,page,source,guidance,
    observe(url,actual){
      if(source&&url===source&&typeof actual==='string'&&!hasSecret(actual))title=actual.trim().slice(0,160)
    },
    check(paragraphs){
      if(count&&paragraphs.filter(s=>s.trim()).length!==count)fail('用户要求 '+count+' 段。请用 paragraphs 字符串数组，每段一项。')
      const body=paragraphs.join('\n')
      if(source){
        if(!title)fail('尚未核对用户指定的网页，请先用 Browser 读取该页。')
        if(!body.includes(title))fail('请对照已读取的网页标题，保留原文。')
        if(/(?:网址|URL|链接)/iu.test(p)&&!/(?:不含|不要|省略|去掉).{0,5}(?:网址|URL|链接)/iu.test(p)&&
           !body.includes(new URL(source).pathname==='/'?source.replace(/\/$/u,''):source))fail('请写入指定的网页网址。')
      }
      if(page){
        const pdfs=[...(c.mediaInput||[]),...(c.pageReads?.values()||[])].filter(m=>/\.pdf$/iu.test(m.name)&&typeof m.text==='string')
        if(!pdfs.length)fail('请先用 Read 核对 PDF 第 '+page+' 页的编号。')
        if(pdfs.length===1){
          const block=pdfs[0].text.split(/(?=^\[PDF \d+ \/ \d+\]\n)/mu).find(t=>t.startsWith('[PDF '+page+' / '))
          if(!block)fail('尚未读取指定的 PDF 页，请核对页码。')
          const codes=[...new Set(block.match(/\b[A-Z]{2,15}-[0-9]{3,12}\b/gu)||[])]
          if(codes.length===1){
            if(!body.includes(codes[0]))fail('请在正文写入指定页的实际编号。')
            if(separate&&!paragraphs.some(s=>s.includes(codes[0])&&!s.includes(title)))fail(guidance)
          }
        }
      }
    }}
}
