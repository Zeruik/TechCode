import {colors,imageFor,illustration} from './studio-art.mjs'

// Units are 96 dpi CSS pixels. The same 1280×720 board maps exactly to
// PowerPoint's native widescreen size. Reserve space for font substitution.
const width=ch=>/[MW@%]/u.test(ch)?1:/[ .,:;!iIl'|]/u.test(ch)?.36:/[\x20-\x7e]/u.test(ch)?.67:1.04
const units=s=>Array.from(s).reduce((n,c)=>n+width(c),0)
export function wrap(text,max){
  const lines=[]
  let line='',n=0
  for(const word of text.match(/[a-zA-Z0-9_-]+|./gu)||[]){
    const part=units(word)>max?[...word]:[word]
    for(const c of part){
      const u=units(c)
      if(line&&n+u>max&&!/^[，。！、？；：）】,.;!?]$/u.test(c)){lines.push(line);line='';n=0}
      line+=c;n+=u
    }
  }
  if(line)lines.push(line)
  return lines
}
function fit(text,w,h,font,bold,min){
  let best
  for(let size=font;size>=min;size--){
    const lines=wrap(text,(w-4)/(size*(bold?1.07:1.03))-.55)
    if(lines.length*size*1.36>h||lines.some(line=>units(line)*size>w))continue
    const candidate={size,lines}
    if(!best)best=candidate
    if(size<best.size*.78)break
    if(lines.length===1||units(lines.at(-1))>.45*units(lines[0]))return candidate
  }
  if(best)return best
  throw Object.assign(Error('单页文字过多，无法在可读字号下排完。请分成更多页或精简要点。'),{code:'STUDIO_OVERFLOW'})
}
export function slideBoard(slide,i,total,key){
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
  const feature=!hero&&short&&(n===1||i%3===2)
  const cards=!hero&&!feature&&n>=2&&n<=3&&bullets.every(v=>units(v)<=61)
  const bg=hero?ink:paper
  if(hero){
    ops.push(...illustration(art,key,777,136,438))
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
  }else{
    rect(72,64,64,7,medium);circle(152,67.5,4,sun)
    text(title,2,70,92,1140,122,50,ink,true,23)
    if(feature){
      rect(800,236,410,374,ink)
      ops.push(...illustration(art,key,833,248,340))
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
  rect(74,663,1132,3,hero?muted:soft)
  rect(74,663,1132*(i+1)/total,3,hero?light:medium)
  return {bg,ops,layout:hero?'hero':feature?'feature':cards?'cards':'rows'}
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
    const content=text?'<p:txBody><a:bodyPr anchor="ctr" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr><a:lstStyle/>'+
      '<a:p><a:pPr algn="l"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:buNone/></a:pPr>'+
      '<a:r><a:rPr lang="zh-CN" sz="'+Math.round(s.size*75)+'" b="'+(s.bold?1:0)+'">'+fill(s.color)+
      '<a:latin typeface="Aptos"/><a:ea typeface="Microsoft YaHei"/></a:rPr><a:t>'+esc(s.text)+'</a:t></a:r></a:p></p:txBody>':''
    return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+name+'"/><p:cNvSpPr'+(text?' txBox="1"':'')+'/><p:nvPr/></p:nvSpPr>'+
      '<p:spPr>'+pos+geometry(s)+(text?'<a:noFill/>':fill(s.color))+'<a:ln><a:noFill/></a:ln></p:spPr>'+content+'</p:sp>'
  }).join('')
  return {background,shapes}
}
