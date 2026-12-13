// Only take unambiguous, paragraph-local markup. Never process links, HTML,
// image references, formulas or backslash escapes as executable content.
export const verbatimWordBody=/正文(?:逐字使用|原样写入)[：:]\s*\u201c([^\u201d\r\n]{1,2000})\u201d[。.]?\s*$/u
const styles={
  '**':'<w:b/>','__':'<w:b/>','*':'<w:i/>','~~':'<w:strike/>',
  '\x60':'<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:shd w:val="clear" w:fill="EEF2F6"/>'
}
// Permit adjacent CJK prose, but not x**2, glob patterns, snake_case or escaped markers.
const inline=new RegExp([
  /(?<![\\\x60])\x60(?<code>[^\x60]+)\x60(?!\x60)/u,
  /(?<![\\*A-Za-z0-9])(?<star>\*\*?)(?![.*/\\\s])(?<emphasis>[^*\x60]*?[^*\x60\\\s])\k<star>(?![*A-Za-z0-9])/u,
  /(?<![\\_A-Za-z0-9])__(?!\s)(?<strong>[^_\x60]*?[^_\x60\\\s])__(?![_A-Za-z0-9])/u,
  /(?<![\\~])~~(?!\s)(?<deleted>[^~\x60]*?[^~\x60\\\s])~~(?!~)/u
].map(re=>re.source).join('|'),'gu')
function runs(line,plain,esc){
  let text='',xml='',start=0
  function run(s,style=''){
    text+=s
    xml+='<w:r>'+(style?'<w:rPr>'+style+'</w:rPr>':'')+'<w:t xml:space="preserve">'+esc(s)+'</w:t></w:r>'
  }
  if(!plain)for(const m of line.matchAll(inline)){
    if(m.index>start)run(line.slice(start,m.index))
    const {code,star,emphasis,strong,deleted}=m.groups
    run(code??emphasis??strong??deleted,styles[star??(code?'\x60':strong?'__':'~~')])
    start=m.index+m[0].length
  }
  if(start<line.length||!xml)run(line.slice(start))
  return {text,xml}
}

// Use genuine Word number definitions. Each independent list can start at
// the author's chosen number, including after a chapter break.
function numbering(lists,w){
  const abstract=lists.map(({kind,start,id})=>{
    const bullet=kind==='•'
    return '<w:abstractNum w:abstractNumId="'+id+'"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0">'+
      '<w:start w:val="'+start+'"/><w:numFmt w:val="'+(bullet?'bullet':'decimal')+'"/><w:suff w:val="space"/>'+
      '<w:lvlText w:val="'+(bullet?kind:'%1'+kind)+'"/><w:lvlJc w:val="left"/>'+
      '<w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>'
  }).join('')
  const concrete=lists.map(({id})=>'<w:num w:numId="'+id+'"><w:abstractNumId w:val="'+id+'"/></w:num>').join('')
  return '<w:numbering xmlns:w="'+w+'">'+abstract+concrete+'</w:numbering>'
}
// Draft preflight and rendering must agree on boundaries. A shorter fence,
// a different marker or a suffix such as ~~~js cannot close an open block.
export function wordFence(line,fence=''){
  const token=line.match(/^ {0,3}(\x60{3,}|~{3,})(.*)$/u)
  if(!token)return fence
  if(fence)return token[1].startsWith(fence)&&!token[2].trim()?'':fence
  return token[1]
}
export function wordBody(paragraphs,w,esc,verbatim,drawings){
  const lines=[],lists=[]
  let current=null,fence=''
  const body=paragraphs.map((line,index)=>{
    if(typeof line!=='string')esc(line)
    const next=wordFence(line,fence)
    const plain=verbatim||!!fence||!!next
    fence=next
    if(drawings?.has(index)){
      current=null
      lines.push('')
      return drawings.get(index)
    }
    const heading=!plain&&line.match(/^(#{1,3}) +(?=\S)/u)
    const signedValue=/^ {0,3}[-+] +\d+(?:\.\d+)?(?:[ °℃%A-Za-z]*| *[=+\-*/].*)$/u.test(line)
    const list=!plain&&!signedValue&&line.match(/^ {0,3}(?:[-*+•]|([1-9]\d{0,5})([.)])) +(?=\S)/u)
    const level=heading?.[1]?.length
    let style=level?'<w:pStyle w:val="Heading'+level+'"/>':'',prefix=''
    if(list){
      const kind=list[2]||'•',n=Number(list[1]||1)
      if(current?.kind!==kind||list[1]&&n!==current.next){
        current={id:lists.length+1,kind,start:n}
        lists.push(current)
      }
      current.next=n+1
      prefix=(list[1]||'')+kind+' '
      style='<w:numPr><w:ilvl w:val="0"/><w:numId w:val="'+current.id+'"/></w:numPr>'
    }else current=null
    const content=runs(line.slice((heading||list)?.[0]?.length||0),plain,esc)
    lines.push(prefix+content.text)
    return '<w:p><w:pPr>'+style+'<w:spacing w:before="'+(level?240:0)+'" w:after="140" w:line="310" w:lineRule="auto"/></w:pPr>'+content.xml+'</w:p>'
  }).join('')
  return {body,after:lines.join('\n'),numbers:lists.length?numbering(lists,w):null}
}
