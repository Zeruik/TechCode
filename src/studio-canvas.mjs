import {illustration,colors,imageFor} from './studio-art.mjs'
import {wrap,fitInside} from './studio-layout.mjs'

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

export function drawLines(ctx,value,x,y,w,h,size,bold,color,min=21){
  ctx.fillStyle='#'+color
  ctx.textBaseline='middle'
  for(;size>=min;size--){
    ctx.font=(bold?'bold ':'')+size+'px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif'
    const lines=wrap(value,w/(size*1.01)-.45).map(s=>s.trim())
    const lineHeight=size*1.32
    if(lines.length*lineHeight>h||lines.some(s=>ctx.measureText(s).width>w))continue
    lines.forEach((s,j)=>ctx.fillText(s,x,y+h/2+lineHeight*(j-(lines.length-1)/2)))
    return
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
function shot(ctx,plan,i,t){
  const {width:w,height:h,slides,palette}=plan
  const portrait=h>w,slide=slides[i],{ink,paper,light,medium,sun,muted}=colors(palette)
  const art=imageFor(slide,i,slides.length,palette),last=i===slides.length-1
  const inset=portrait?58:76,tw=portrait?w-132:652
  const lead=ease(t*5)
  ctx.fillStyle='#'+ink;ctx.fillRect(0,0,w,h)
  const picture=plan.images?.get(i+1)
  if(plan.album){
    if(!picture)throw Error('asset')
    photoPanel(ctx,picture,14,14,w-28,h-28,t,paper)
    return
  }
  ctx.fillStyle='#'+medium;ctx.fillRect(inset,portrait?89:70,tw,3)
  ctx.fillStyle='#'+light;ctx.fillRect(inset,portrait?89:70,tw*(i+t)/slides.length,3)
  const marker=String(i+1).padStart(2,'0')+'  /  '+String(slides.length).padStart(2,'0')
  drawLines(ctx,marker,inset,portrait?106:88,220,44,22,true,light)
  const length=(portrait?462:432)*(.96+.065*t)
  const centerX=portrait?345:986,centerY=(portrait?403:349)+Math.sin(Math.PI*t)*7
  if(picture)photoPanel(ctx,picture,...(portrait?[inset,167,tw,440]:[752,78,450,570]),t,paper)
  else for(const op of illustration(art,palette,centerX-length/2,centerY-length/2,length,.12+t*.75))paintShape(ctx,op)
  const titleTop=portrait?640:158
  const titleH=portrait?174:201
  ctx.save()
  ctx.translate(-20*(1-lead),0);ctx.globalAlpha=.9+.1*lead
  drawLines(ctx,slide.title,inset,titleTop,tw,titleH,i===0||last?66:56,true,paper,26)
  ctx.restore()
  const items=slide.bullets
  const totalH=portrait?248:233
  const count=Math.max(1,items.length)
  let y=titleTop+titleH+20
  const step=totalH/count
  for(const [j,line] of items.entries()){
    const shown=ease((t-.035*j)*5)
    ctx.save()
    ctx.translate(0,12*(1-shown))
    ctx.globalAlpha=.84+.16*shown
    ctx.fillStyle='#'+(j%2?sun:light)
    ctx.beginPath();ctx.arc(inset+6,y+step/2,6,0,Math.PI*2);ctx.fill()
    drawLines(ctx,line,inset+34,y,tw-34,step,count===1?38:31,false,light,20)
    ctx.restore()
    y+=step
  }
  ctx.fillStyle='#'+muted
  ctx.fillRect(inset,portrait?1136:666,tw,2)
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
