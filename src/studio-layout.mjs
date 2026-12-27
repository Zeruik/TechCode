import {colors,imageFor,illustration} from './studio-art.mjs'

// Units are 96 dpi CSS pixels. The same 1280×720 board maps exactly to
// PowerPoint's native widescreen size. Reserve space for font substitution.
const width=ch=>/[MW@%]/u.test(ch)?1:/[ .,:;!iIl'|]/u.test(ch)?.36:/[\x20-\x7e]/u.test(ch)?.67:1.04
const units=s=>Array.from(s).reduce((n,c)=>n+width(c),0)
// Split once per text, not per candidate font size. Line endings add no
// characters to the editable object. Keep times, precision and units together.
let words,glyphs
const opener=/[(（《【「『“‘〔]$/u,closer=/^[，。！？、；：）】》”’，」』〕…%,.;!?)％]/u
const sentence=/[，。！？、；：,.;!?][）】》”’」』]*$/u
function tokenize(text){
  words??=new Intl.Segmenter('zh',{granularity:'word'})
  const tokens=[]
  for(const chunk of text.match(/\d+(?:[.:/-]\d+)*(?:[%％℃°]|[a-zA-Z]+)?|[a-zA-Z][a-zA-Z0-9_-]*|[^\da-zA-Z]+/gu)||[]){
    if(/^[\da-zA-Z]/u.test(chunk))tokens.push(chunk)
    else for(const {segment} of words.segment(chunk))tokens.push(segment)
  }
  return tokens
}
export function wrap(text,max,tokens=tokenize(text)){
  if(!text||units(text)<=max)return text?[text]:[]
  const chunks=[]
  for(const token of tokens){
    if(units(token)<=max)chunks.push(token)
    else{
      glyphs??=new Intl.Segmenter('zh',{granularity:'grapheme'})
      for(const {segment} of glyphs.segment(token))chunks.push(segment)
    }
  }
  // Find a small, balanced set of lines. Prefer a complete clause, then
  // a word boundary. Closing marks must travel with the preceding word.
  // A quoted title can contain words the dictionary splits differently.
  // If the phrase fits, prefer a fresh line to a split inside its quotes.
  const quoted=new Set()
  let start=-1
  for(let i=0;i<chunks.length;i++){
    if(/^[《“「『【]$/u.test(chunks[i]))start=i
    else if(start!==-1&&/^[》”」』】]$/u.test(chunks[i])){
      if(units(chunks.slice(start,i+1).join(''))<=max)
        for(let j=start;j<i;j++)quoted.add(j)
      start=-1
    }
  }
  const n=chunks.length,dp=new Array(n+1),ends=new Array(n),sizes=chunks.map(units)
  dp[n]=0
  for(let i=n-1;i>=0;i--){
    let length=0,best=Infinity
    for(let j=i;j<n;j++){
      length+=sizes[j]
      const next=chunks[j+1],tail=chunks[j]
      if(j>i&&length>max)break
      const illegal=opener.test(tail)||closer.test(next)||/^\s/u.test(next)
      const pause=sentence.test(tail.trimEnd())
      const penalty=!next?0:illegal?200:quoted.has(j)?9:pause?0:1.25
      const cost=dp[j+1]+penalty+4+Math.pow((max-length)/Math.max(1,max),2)*5
      if(cost<best){best=cost;ends[i]=j+1}
    }
    dp[i]=best
  }
  const lines=[]
  for(let i=0;i<n;i=ends[i])lines.push(chunks.slice(i,ends[i]).join(''))
  return lines
}
function fit(text,w,h,font,bold,min){
  let best
  const tokens=tokenize(text)
  for(let size=font;size>=min;size--){
    const lines=wrap(text,(w-4)/(size*(bold?1.07:1.03))-.55,tokens)
    if(lines.length*size*1.36>h||lines.some(line=>units(line)*size>w))continue
    const candidate={size,lines}
    if(!best)best=candidate
    if(size<best.size*.78)break
    if(lines.length===1||units(lines.at(-1))>.45*units(lines[0]))return candidate
  }
  if(best)return best
  throw Object.assign(Error('单页文字过多，无法在可读字号下排完。请分成更多页或精简要点。'),{code:'STUDIO_OVERFLOW'})
}
// After a targeted revision the illustration, font and positions must remain
// identical. Never infer a new layout from the replacement's subject.
export function fixedText(text,w,h,font,bold){
  return fit(text,w,h,font,bold,font).lines
}
export function fitInside(photo,x,y,w,h){
  const scale=Math.min(w/photo.width,h/photo.height)
  const width=photo.width*scale,height=photo.height*scale
  return {x:x+(w-width)/2,y:y+(h-height)/2,w:width,h:height}
}
export function slideBoard(slide,i,total,key,photo){
  const {ink,paper,light,medium,sun,soft,muted}=colors(key)
  const {title,bullets=[]}=slide,n=bullets.length
  const art=imageFor(slide,i,total,key)
  const ops=[]
  const rect=(x,y,w,h,color)=>ops.push({type:'rect',x,y,w,h,color})
  const circle=(x,y,r,color)=>ops.push({type:'ellipse',x:x-r,y:y-r,w:r*2,h:r*2,color})
  const text=(value,id,x,y,w,h,font,color,bold=false,min=19)=>{
    ops.push({type:'text',text:value,id,x,y,w,h,color,bold,...fit(value,w,h,font,bold,min)})
  }
  const short=n<=3&&bullets.every(v=>units(v)<45)&&units(title)<=40
  const hero=short&&(!i||i===total-1||!n)
  const feature=!hero&&(!!photo||short&&(n===1||i%3===2))
  const cards=!hero&&!feature&&n>=2&&n<=3&&bullets.every(v=>units(v)<=61)
  const split=feature&&!photo&&n===1&&i%3===2
  const featureBand=feature&&!photo&&n===1&&i%3===0
  const bg=hero?ink:paper
  if(hero){
    if(photo)ops.push({type:'photo',...fitInside(photo,762,70,452,558),thumb:photo.thumb})
    else ops.push(...illustration(art,key,777,136,438))
    rect(76,88,80,8,light);circle(175,92,5,sun)
    const headline=fit(title,660,n>1?214:264,68,true,28)
    const h=Math.ceil(headline.lines.length*headline.size*1.36)
    const step=(464-h)/Math.max(n,1)
    const details=bullets.map(b=>fit(b,655,step-8,n>1?29:33,false,17))
    const heights=details.map(d=>Math.ceil(d.lines.length*d.size*1.36))
    const top=368-(h+(n?32:0)+heights.reduce((v,l)=>v+l+7,0))/2
    ops.push({type:'text',id:2,text:title,x:72,y:top,w:660,h,color:paper,bold:true,...headline})
    let y=top+h+32
    details.forEach((d,j)=>{
      ops.push({type:'text',id:j+3,text:bullets[j],x:76,y,w:655,h:heights[j],color:light,...d})
      y+=heights[j]+7
    })
  }else if(split){
    // A full-height illustration and a single, left-aligned explanation.
    rect(0,0,526,720,ink)
    ops.push(...illustration(art,key,37,108,452))
    rect(597,111,62,8,medium);circle(676,115,5,sun)
    const headline=fit(title,617,198,57,true,24)
    const detail=fit(bullets[0],607,253,35,false,21)
    const h=Math.ceil(headline.lines.length*headline.size*1.36)
    const dh=Math.ceil(detail.lines.length*detail.size*1.36)
    const y=Math.max(147,364-(h+dh+45)/2)
    ops.push({type:'text',id:2,text:title,x:593,y,w:617,h,color:ink,bold:true,...headline})
    ops.push({type:'text',id:3,text:bullets[0],x:596,y:y+h+45,w:607,h:dh,color:muted,...detail})
  }else if(featureBand){
    rect(0,0,1280,272,ink)
    rect(75,67,74,7,light);circle(167,70,5,sun)
    text(title,2,72,93,755,144,56,paper,true,25)
    rect(879,74,325,343,muted)
    ops.push(...illustration(art,key,888,86,307))
    rect(75,345,8,209,medium)
    text(bullets[0],3,116,327,709,246,41,ink,false,22)
  }else{
    rect(72,64,64,7,medium);circle(152,67.5,4,sun)
    text(title,2,70,92,1140,122,50,ink,true,23)
    if(feature){
      if(photo)ops.push({type:'photo',...fitInside(photo,762,221,450,403),thumb:photo.thumb})
      else{
        rect(800,236,410,374,ink)
        ops.push(...illustration(art,key,833,248,340))
      }
      bullets.forEach((b,j)=>{
        const h=366/n,y=241+j*h
        circle(85,y+h/2,10,j%2?sun:medium)
        text(b,3+j,120,y,618,h-8,n>1?33:40,muted,n===1)
      })
    }else if(cards){
      const w=(1136-(n-1)*22)/n
      bullets.forEach((b,j)=>{
        const x=72+j*(w+22),y=244,jewel=j===0?light:j===1?sun:paper
        rect(x,y,w,352,j===0?ink:j===1?soft:muted)
        for(let k=0;k<=j;k++)circle(x+44+22*k,y+44,8,j===1?medium:jewel)
        rect(x+32,y+86,w-64,2,j===1?medium:jewel)
        text(b,j+3,x+32,y+109,w-64,210,34,j===1?ink:paper,true)
      })
    }else{
      const cols=n>6?2:1,rows=Math.ceil(n/cols),h=417/rows
      bullets.forEach((b,j)=>{
        const x=72+Math.floor(j/rows)*574,y=226+(j%rows)*h,w=cols===2?548:1136
        rect(x,y,w,2,soft)
        rect(x,y+h/2-7,13,13,j%2?sun:medium)
        text(b,3+j,x+38,y+3,w-48,h-6,n<=4?32:27,ink,false,17)
      })
    }
  }
  const x0=split?596:74
  rect(x0,663,1206-x0,3,hero?muted:soft)
  rect(x0,663,(1206-x0)*(i+1)/total,3,hero?light:medium)
  return {bg,ops,layout:hero?'hero':split?'split':featureBand?'band':feature?'feature':cards?'cards':'rows'}
}

const fill=color=>'<a:solidFill><a:srgbClr val="'+color+'"/></a:solidFill>'
const u=n=>Math.round(n*9525)
function geometry(s){
  if(!s.points)return '<a:prstGeom prst="'+(s.type==='ellipse'?'ellipse':'rect')+'"><a:avLst/></a:prstGeom>'
  const lines=s.points.map(([x,y],i)=>{
    const op=i?'lnTo':'moveTo'
    return '<a:'+op+'><a:pt x="'+Math.round(x*10000)+'" y="'+Math.round(y*10000)+'"/></a:'+op+'>'
  }).join('')
  return '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/><a:pathLst><a:path w="10000" h="10000">'+lines+'<a:close/></a:path></a:pathLst></a:custGeom>'
}
export function slideArtwork(board,esc){
  const background='<p:bg><p:bgPr>'+fill(board.bg)+'<a:effectLst/></p:bgPr></p:bg>'
  const shapes=board.ops.map((s,k)=>{
    const text=s.type==='text',id=text?s.id:k+100
    const name=text?id===2?'Title':id===3?'Body':'Point '+(id-2):'Art '+id
    const pos='<a:xfrm><a:off x="'+u(s.x)+'" y="'+u(s.y)+'"/><a:ext cx="'+u(s.w)+'" cy="'+u(s.h)+'"/></a:xfrm>'
    if(s.type==='photo')return '<p:pic><p:nvPicPr><p:cNvPr id="'+id+'" name="Photo '+id+'"/>'+
      '<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>'+
      '<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>'+
      '<p:spPr>'+pos+'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
    const content=text?'<p:txBody><a:bodyPr anchor="ctr" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr><a:lstStyle/>'+
      '<a:p><a:pPr algn="l"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:buNone/></a:pPr>'+
      '<a:r><a:rPr lang="zh-CN" sz="'+Math.round(s.size*75)+'" b="'+(s.bold?1:0)+'">'+fill(s.color)+
      '<a:latin typeface="Aptos"/><a:ea typeface="Microsoft YaHei"/></a:rPr><a:t>'+esc(s.text)+'</a:t></a:r></a:p></p:txBody>':''
    return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+name+'"/><p:cNvSpPr'+(text?' txBox="1"':'')+'/><p:nvPr/></p:nvSpPr>'+
      '<p:spPr>'+pos+geometry(s)+(text?'<a:noFill/>':fill(s.color))+'<a:ln><a:noFill/></a:ln></p:spPr>'+content+'</p:sp>'
  }).join('')
  return {background,shapes}
}
