import {wordFence} from './word-body.mjs'

export const wordLimits=Object.freeze({fileBytes:120000,totalBytes:600000,paragraphs:2400,files:8})
const format='每行使用「草稿路径 | 章标题 | 首段号-末段号 | 每段最少汉字数」，如需插图可再加「| 同目录图片.png」。也可整批只填写草稿路径。'

// These fields come from the user's ordered list. In particular, a link or
// filename inside model-generated Markdown never requests access to a picture.
export function chapterSpecs(files){
  if(!Array.isArray(files)||files.length<2||files.length>wordLimits.files)throw Error('Word 分章清单需要 2 到 8 个草稿。')
  let previous
  const declared=files.some(line=>typeof line==='string'&&line.includes('|'))
  return files.map((line,index)=>{
    if(typeof line!=='string'||line.length>420||/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u.test(line))throw Error(format)
    if(!declared)return {file:line}
    const fields=line.split('|').map(x=>x.trim())
    const [file,title,range,min,image]=fields
    const matched=/^(\d{1,6})\s*[-–]\s*(\d{1,6})$/u.exec(range)
    if(![4,5].includes(fields.length)||!title||!matched||!/^\d{1,5}$/u.test(min)||
      (fields.length===5&&!/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,63}\.png$/iu.test(image)))throw Error(format)
    const from=Number(matched[1]),to=Number(matched[2])
    if(from<1||to<from||to-from>=wordLimits.paragraphs||previous!=null&&from!==previous+1)
      throw Error('第 '+(index+1)+' 章的段号范围无效或不连续。请核对清单顺序和范围。')
    previous=to
    return {file,title,from,to,min:Number(min),image}
  })
}

function numbered(line){
  const m=/^(?:第(\d{1,6})段[：: ]|(\d{1,6})[.、)）][ \u3000]*|【(\d{1,6})】|\[(\d{1,6})\])\s*(.+)$/u.exec(line)
  return m?{number:Number(m[1]||m[2]||m[3]||m[4]),body:m[5]}:null
}
export function checkChapter(lines,spec={}){
  const heading=/^#{1,3} +(\S.*)$/u.exec(lines[0]||'')
  if(!heading||!lines.slice(1).some(s=>s.trim()))throw Error('首行需要 Markdown 章标题，第二行起应有正文。')
  if(spec.title&&heading[1].trim()!==spec.title)throw Error('章标题与清单不一致。')
  let fence='',expected=spec.from
  for(const line of lines.slice(1)){
    const prev=fence
    fence=wordFence(line,prev)
    // Ancillary headings, bullets and code remain in place but cannot be
    // counted as required numbered paragraphs.
    if(!spec.title||prev||fence||!line.trim()||/^(?:#{2,3}|[-*+•]) +\S/u.test(line))continue
    const parsed=numbered(line)
    if(!parsed||expected>spec.to||parsed.number!==expected)
      throw Error(expected>spec.to?'正文超出约定的段号范围。':'应为第 '+expected+' 段。请核对缺段、重号、顺序或未编号正文。')
    if((parsed.body.match(/\p{Script=Han}/gu)||[]).length<spec.min)
      throw Error('第 '+expected+' 段正文不足 '+spec.min+' 个汉字。')
    expected++
  }
  if(fence)throw Error('Markdown 代码围栏未闭合，请在本章内关闭后再合并。')
  if(spec.title&&expected<=spec.to)throw Error('缺少第 '+expected+' 段至第 '+spec.to+' 段。')
}

// Plan *before* writing. Keep all author-supplied lines exactly once and
// split only at safe boundaries. Each batch has its own explicit heading,
// which the caller must present in the ordered approval list.
export function planWordBatches(lines,{heading,limit=wordLimits.fileBytes}){
  if(!Number.isSafeInteger(limit)||limit<1||limit>wordLimits.fileBytes||!Array.isArray(lines)||!lines.length||lines.length>wordLimits.paragraphs)
    throw Error('分章容量或段落数无效。')
  const batches=[]
  let n=0,total=0
  while(n<lines.length){
    const header=heading(batches.length)
    if(typeof header!=='string'||!/^#{1,3} +\S[^\r\n]*$/u.test(header))throw Error('请列出每批的章标题。')
    let size=Buffer.byteLength(header+'\n'),end=n,fence=''
    for(let i=n;i<lines.length;i++){
      const line=lines[i]
      if(typeof line!=='string'||/[\r\n]/.test(line))throw Error('请将正文按行传入。')
      size+=Buffer.byteLength(line+'\n')
      if(size>limit)break
      fence=wordFence(line,fence)
      if(!fence)end=i+1
    }
    if(end===n)throw Error('第 '+(n+1)+' 行所在段落或代码块无法安全分批，请核对字节数和代码围栏。')
    const content=[header,...lines.slice(n,end)].join('\n')+'\n'
    const bytes=Buffer.byteLength(content)
    batches.push({content,bytes,start:n,end})
    total+=bytes
    if(total>wordLimits.totalBytes||batches.length>wordLimits.files||batches.length+lines.length>wordLimits.paragraphs)
      throw Error('超过单次 Word 合并上限，请分成多个文档。')
    n=end
  }
  return batches
}
