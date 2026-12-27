import {illustration,colors,imageFor} from './studio-art.mjs'
import {wrap,fitInside} from './studio-layout.mjs'
import {movieLandscape,paintLandscape} from './studio-landscape.mjs'

const clamp=n=>Math.min(1,Math.max(0,n))
const ease=t=>1-(1-clamp(t))**3
export function paintShape(ctx,s){
  const {x,y,w,h}=s
  ctx.fillStyle='#'+s.color
  if(s.type==='ellipse'){
    ctx.beginPath();ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2);ctx.fill()
  }else if(s.type==='poly'){
    ctx.beginPath()
    for(const [px,py] of s.points)ctx.lineTo(x+px*w,y+py*h)
    ctx.closePath();ctx.fill()
  }else ctx.fillRect(x,y,w,h)
}

// Text does not change between the frames of a shot. Share the measured
// layout only within this renderer, never across conversations.
const lineLayouts=new WeakMap()
export function drawLines(ctx,value,x,y,w,h,size,bold,color,min=21,flow=false){
  ctx.fillStyle='#'+color
  ctx.textBaseline='middle'
  let cache=lineLayouts.get(ctx)
  if(!cache){cache=new Map();lineLayouts.set(ctx,cache)}
  const key=[size,w,h,bold,min,value].join('/')
  const draw=({lines,font,lineHeight})=>{
    ctx.font=font
    const top=flow?y:y+(h-lines.length*lineHeight)/2
    lines.forEach((s,j)=>ctx.fillText(s,x,top+lineHeight*(j+.5)))
    return lines.length*lineHeight
  }
  if(cache.has(key))return draw(cache.get(key))
  for(;size>=min;size--){
    ctx.font=(bold?'bold ':'')+size+'px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif'
    const lines=wrap(value,w/(size*1.01)-.45).map(s=>s.trim())
    const lineHeight=size*1.32
    if(lines.length*lineHeight>h||lines.some(s=>ctx.measureText(s).width>w))continue
    const layout={lines,font:ctx.font,lineHeight}
    if(cache.size<128)cache.set(key,layout)
    return draw(layout)
  }
  throw Error('overflow')
}

// Render at exact media time, not using animation timers or screen capture.
function photoPanel(ctx,image,x,y,width,height,t,edge){
  const box=fitInside(image,x,y,width,height)
  const gain=.957+.043*(.5-.5*Math.cos(t*Math.PI))
  const w=gain*box.w,h=gain*box.h
  const left=box.x+(box.w-w)*.5,top=box.y+(box.h-h)*.5
  ctx.save()
  ctx.imageSmoothingEnabled=true
  ctx.imageSmoothingQuality='high'
  ctx.fillStyle='#'+edge
  ctx.fillRect(left-2,top-2,w+4,h+4)
  ctx.drawImage(image,left,top,w,h)
  ctx.restore()
}
const backdrops=new WeakMap()
function storyFrame(ctx,plan,kind,art,i,t){
  const {width:w,height:h,slides,palette}=plan,scene=slides[i]
  const portrait=h>w,first=!i,last=i===slides.length-1,hero=first||last
  const {ink,paper,light,accent}=paintLandscape(ctx,kind,plan,i,t)
  const inset=portrait?60:74,tw=portrait?w-inset*2:626
  const rise=ease(t*4),top=portrait?736:165,headH=portrait?181:216
  const focus=/^(?:phases|moon|rain|insect|seed|roots|sprout|soil|fruit|lamp|diffuse|prism|contrast|stargaze|planet|sketch|book|swatch|clock|place|calendar|network|shield|team)$/u.test(art)
  if(focus&&(!hero||kind==='stars'||kind==='woods'||kind==='rain')){
    const cx=portrait?w*(i%2?.64:.35):936
    const cy=(portrait?421:341)+8*Math.sin(i+t*Math.PI)
    const d=(portrait?329:392)*(.96+.04*rise+.035*t)
    ctx.save()
    ctx.translate(cx,cy)
    ctx.fillStyle='#'+ink+'d9'
    ctx.beginPath();ctx.arc(0,0,d*.54,0,2*Math.PI);ctx.fill()
    ctx.strokeStyle='#'+paper+'80';ctx.lineWidth=1.7
    ctx.beginPath();ctx.arc(0,0,d*.565,t*.29,t*.29+Math.PI*1.45);ctx.stroke()
    ctx.rotate((1-rise)*-.11)
    for(const op of illustration(art,palette,-d/2,-d/2,d,.12+t*.75))paintShape(ctx,op)
    ctx.restore()
  }
  // Keep the subtitle area separate from the scenic focus and from the
  // controls overlaid by desktop and phone video players.
  ctx.save()
  const mark=String(i+1).padStart(2,'0')
  const dx=inset+(portrait?1:0),dy=portrait?657:90
  drawLines(ctx,mark,dx,dy,48,41,25,true,light)
  ctx.fillStyle='#'+paper+'54'
  ctx.fillRect(dx+52,dy+19,120,3)
  ctx.fillStyle='#'+light
  ctx.fillRect(dx+52,dy+19,120*(i+t)/slides.length,3)
  ctx.translate(0,13*(1-rise))
  const used=drawLines(ctx,scene.title,inset,top,tw,headH,hero?72:60,true,paper,26,true)
  const count=scene.bullets.length
  const step=((portrait?240:232)-12*(count-1))/Math.max(1,count)
  let lineY=top+used+(portrait?27:32)
  for(const [index,line] of scene.bullets.entries()){
    ctx.globalAlpha=.86+.14*ease((t-.045*index)*6)
    if(count>1){
      ctx.fillStyle='#'+accent
      ctx.fillRect(inset,lineY+18,14,4)
    }
    const indent=count>1?30:0
    lineY+=drawLines(ctx,line,inset+indent,lineY,tw-indent,step,count===1?44:33,false,light,20,true)+12
  }
  ctx.restore()
}
// A moving technical drawing behind the illustration keeps graphs and
// statistics entirely user-supplied. No sample values appear in the scene.
function printField(ctx,{ink,medium,light},width,height,x,y,r,i,t){
  const tone=ctx.createRadialGradient(x,y,r*.25,x,y,r*2.35)
  tone.addColorStop(0,'#'+medium+'88')
  tone.addColorStop(1,'#'+ink)
  ctx.fillStyle=tone;ctx.fillRect(0,0,width,height)
  ctx.save();ctx.translate(x,y)
  ctx.strokeStyle='#'+light+'34'
  ctx.lineWidth=1.5
  ctx.rotate(t*.27+i*.75)
  for(let k=0;k<4;k++){
    const a=k*1.6
    ctx.beginPath();ctx.arc(0,0,r*(1.14+k*.097),a,a+1.45+k*.4);ctx.stroke()
  }
  for(let k=0;k<30;k++){
    const d=r*1.24
    ctx.rotate(Math.PI/15)
    ctx.fillStyle='#'+light+(k%5?'6d':'a6')
    ctx.fillRect(d,-1,k%5?3:10,2)
  }
  ctx.restore()
}
function shot(ctx,plan,i,t){
  const {width:w,height:h,slides,palette}=plan
  const portrait=h>w,slide=slides[i],{ink,paper,light,medium,sun,muted}=colors(palette)
  const art=imageFor(slide,i,slides.length,palette),last=i===slides.length-1
  const inset=portrait?58:76,tw=portrait?w-132:652
  const lead=ease(t*5)
  const picture=plan.images?.get(i+1)
  if(!backdrops.has(plan))backdrops.set(plan,movieLandscape(slides))
  const vista=backdrops.get(plan)
  if(vista&&!picture&&!plan.album)return storyFrame(ctx,plan,vista,art,i,t)
  ctx.fillStyle='#'+ink;ctx.fillRect(0,0,w,h)
  if(plan.album){
    if(!picture)throw Error('asset')
    photoPanel(ctx,picture,14,14,w-28,h-28,t,paper)
    return
  }
  const centerX=portrait?355:990,centerY=(portrait?374:349)+Math.sin(Math.PI*t)*7
  if(!picture)printField(ctx,{ink,medium,light},w,h,centerX,centerY,205,i,t)
  ctx.fillStyle='#'+medium;ctx.fillRect(inset,portrait?89:70,tw,3)
  ctx.fillStyle='#'+light;ctx.fillRect(inset,portrait?89:70,tw*(i+t)/slides.length,3)
  const marker=String(i+1).padStart(2,'0')+'  /  '+String(slides.length).padStart(2,'0')
  drawLines(ctx,marker,inset,portrait?106:88,220,44,22,true,light)
  const length=(portrait?462:432)*(.96+.065*t)
  if(picture)photoPanel(ctx,picture,...(portrait?[inset,167,tw,440]:[752,78,450,570]),t,paper)
  else for(const op of illustration(art,palette,centerX-length/2,centerY-length/2,length,.12+t*.75))paintShape(ctx,op)
  const titleTop=portrait?686:177
  const titleH=portrait?174:201
  ctx.save()
  ctx.translate(-20*(1-lead),0);ctx.globalAlpha=.9+.1*lead
  const used=drawLines(ctx,slide.title,inset,titleTop,tw,titleH,i===0||last?68:58,true,paper,26,true)
  ctx.restore()
  const items=slide.bullets
  const totalH=portrait?228:230
  const count=Math.max(1,items.length)
  let y=titleTop+used+32
  const step=(totalH-13*(count-1))/count
  for(const [j,line] of items.entries()){
    const shown=ease((t-.035*j)*5)
    ctx.save()
    ctx.translate(0,12*(1-shown))
    ctx.globalAlpha=.84+.16*shown
    ctx.fillStyle='#'+(j%2?sun:light)
    if(count>1){
      ctx.beginPath();ctx.arc(inset+6,y+19,5,0,Math.PI*2);ctx.fill()
    }
    const indent=count>1?31:0
    y+=drawLines(ctx,line,inset+indent,y,tw-indent,step,count===1?42:31,false,light,20,true)+13
    ctx.restore()
  }
  ctx.fillStyle='#'+muted
  ctx.fillRect(inset,portrait?1160:671,tw,2)
}
export function sceneStart(plan,i){
  return plan.cuts?.[i]??Math.ceil(i*plan.frames/plan.slides.length)
}
export function frameScene(plan,frame){
  if(!plan.cuts)return Math.floor(frame*plan.slides.length/plan.frames)
  return plan.cuts.findIndex(v=>v>frame)-1
}
export function drawMovieFrame(ctx,plan,frame){
  const {slides,width,height}=plan
  const i=frameScene(plan,frame),start=sceneStart(plan,i)
  const t=(frame-start)/(sceneStart(plan,i+1)-start)
  shot(ctx,plan,i,t)
  // A short curtain leaves the entire first and last frame readable.
  const m=(t-.88)/.12
  if(i+1<slides.length&&m>0){
    const edge=width*(.5+.5*Math.cos(Math.PI*m))
    ctx.save();ctx.beginPath();ctx.rect(edge,0,width-edge,height);ctx.clip()
    shot(ctx,plan,i+1,0);ctx.restore()
    ctx.fillStyle='#'+colors(plan.palette).sun
    ctx.fillRect(edge-7,0,7,height)
  }
}
