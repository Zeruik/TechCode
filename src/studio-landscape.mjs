// Procedural scenery in local canvas coordinates. No image generation API,
// asset downloads, random frames, screen capture or external graphics code.
const scenes=[
  ['dawn',/日出|朝霞|清晨|黎明|晨曦|破晓|sunrise|\bdawn\b/iu],
  ['dusk',/日落|夕阳|傍晚|晚霞|落日|黄昏|霞光|暮色|sunset|dusk/iu],
  ['stars',/月相|月亮|月球|星空|银河|夜[空景]|星光|天文|灯[光火]|光污染|光害|观星|星星|流星|行星|astronom|moon|night sky|stargaz/iu],
  ['rain',/积水|雨天|下雨|暴雨|雨水|降水|降雨|防涝|海绵城市|水循环|雨季|阴雨|\brain(?:fall|y|storm)?\b/iu],
  ['woods',/一棵树|树木|生长|森林|山林|种子|植物|幼苗|发芽|树苗|树林|绿叶|公园|花园|苗圃|绿化|春游|竹林|郊游|远足|山野|爬山|\b(?:forests?|gardens?|plants?|seeds?|trees?|hiking)\b/iu],
  ['water',/海[岸边上洋浪面]|大海|海岛|青山|河流|河谷|水面|江[南河边]|航[海行]|湖[泊边面]|波浪|帆船|水乡|旅行|远航|\b(?:ocean|sailing|coast|lakes?|rivers?)\b/iu],
  ['city',/城市|都市|街景|通勤|交通|天际线|建筑|出行|地铁|\b(?:city|cities|urban|skyline)\b/iu]
]
const guess=text=>scenes.find(([,re])=>re.test(text))?.[0]
export function movieLandscape(slides){
  const direct=guess(slides[0].title)
  if(direct)return direct
  const counts=new Map()
  for(const s of slides){
    const k=guess(s.title+' '+s.bullets.join(' '))
    if(k)counts.set(k,(counts.get(k)||0)+1)
  }
  return [...counts].filter(([,n])=>n>=Math.max(2,Math.ceil(slides.length*.4))).sort((a,b)=>b[1]-a[1])[0]?.[0]
}
// Top sky, mid sky, horizon, far hills through shore, water, light.
const hues={
  dusk:['20234c','b3556c','ffbd71','d97967','88405f','482f56','281e39','e88967','fff2ae'],
  dawn:['31426c','ee916f','ffdc91','e3a273','99677a','4b425d','282639','ec9970','fff3bd'],
  stars:['080f26','1d4271','9c9baf','4e6390','253f63','192b47','081729','274169','f6f3d4'],
  water:['062d53','308ca3','f2e1ad','7fb4aa','368997','0c556e','073547','17889e','fff2be'],
  woods:['123b48','58a597','ffe7ac','85b4a0','4e8875','1e5952','0c3335','3f8476','fff1c2'],
  rain:['132a43','527384','a4bcc0','688c94','416577','1d4158','102b3b','3a6a75','dbebea'],
  city:['141e40','735085','ffa278','bb6972','694372','35365d','171e31','6270a2','ffdf9d']
}
const tau=2*Math.PI
const wave=x=>Math.sin(x*tau)
const fract=x=>x-Math.floor(x)
const rand=i=>fract(Math.sin(i*117.7+42.6)*3423.13)
function fill(ctx,style,x,y,w,h){ctx.fillStyle=style;ctx.fillRect(x,y,w,h)}
function circle(ctx,x,y,r,color){
  ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fillStyle=color;ctx.fill()
}
function gradient(ctx,to,stops,across=false){
  const g=ctx.createLinearGradient(0,0,across?to:0,across?0:to)
  for(const [v,c] of stops)g.addColorStop(v,'#'+c)
  return g
}
function hill(ctx,w,y,amplitude,depth,phase,color){
  const start=-w*.25
  ctx.beginPath();ctx.moveTo(start,y+amplitude*2)
  for(let j=-24;j<=120;j++){
    const x=j/96,z=x+phase+depth*.41
    const dy=.49*wave(z*1.16)+.23*wave(z*2.37)+.15*wave(z*4.93)+.08*wave(z*9.81)+.032*wave(z*21)
    ctx.lineTo(x*w,y+amplitude*dy)
  }
  ctx.lineTo(w*1.25,y+amplitude*2);ctx.closePath();ctx.fillStyle='#'+color;ctx.fill()
}
function fir(ctx,x,y,h){
  ctx.moveTo(x,y-h)
  for(let side=-1;side<=1;side+=2){
    if(side===1)ctx.moveTo(x,y-h)
    for(let i=0;i<4;i++){
      const v=h*(.18+i*.17),d=h*(.055+i*.037)
      ctx.lineTo(x+side*d,y-h+v)
      ctx.lineTo(x+side*d*.44,y-h+v-h*.035)
    }
    ctx.lineTo(x+side*h*.195,y);ctx.lineTo(x,y);ctx.closePath()
  }
}
// Three independent depth planes. Horizontal movement increases toward
// the camera. The next shot starts at its own vantage point on a cut.
function trees(ctx,w,y,h,n,step,color){
  ctx.fillStyle='#'+color
  ctx.beginPath()
  for(let j=-5;j<n+6;j++){
    const v=rand(j+15*n)
    const x=(j+.28*v-step)*w/n
    fir(ctx,x,y+h*.08,h*(.38+.68*v))
  }
  ctx.fill()
}
function skyline(ctx,w,h,y,move,color,light,lit){
  for(let i=-2;i<26;i++){
    const x=(i-move)*w/22,width=w*(1+rand(i+2)*.24)/22
    const height=h*(.035+.125*rand(i)),top=y-height
    fill(ctx,'#'+color,x,top,width,height+1)
    fill(ctx,'#'+color,x+width*.25,top-height*.065,width*.5,height*.07)
    if(i%4===2)fill(ctx,'#'+color,x+width*.6,top-height*.26,1.4,height*.28)
    if(!lit)continue
    for(let j=1;j<=3;j++){
      const v=rand(j+92*i)
      if(v<.43)continue
      fill(ctx,'#'+light+(v>.82?'EF':'80'),x+j*width*.2,top+(v-.35)*height,w*.005,h*.004)
    }
  }
}
function birds(ctx,x,y,u,t,color){
  ctx.strokeStyle='#'+color;ctx.lineWidth=2.4*u;ctx.lineCap='round'
  for(let i=0;i<4;i++){
    const px=x+u*(i*38+t*61),py=y+(i%2*23-i*12+4*wave(t*.55+i*.2))*u
    const wing=(.5+wave(.42*i+t*2))*7*u,r=(13-i*1.65)*u
    ctx.beginPath();ctx.moveTo(px-r,py-wing);ctx.quadraticCurveTo(px-r*.5,py-4*u,px,py)
    ctx.quadraticCurveTo(px+r*.5,py-4*u,px+r,py-wing);ctx.stroke()
  }
}
function grass(ctx,x,y,u,t,color,seed,sign){
  ctx.fillStyle='#'+color;ctx.beginPath()
  for(let j=0;j<38;j++){
    const height=(24+rand(j+128*seed)*152)*u
    const left=x+rand(j+seed)*140*u*sign
    const drift=(.3*(rand(77+j)-.5)+.17*sign+.08*wave(t*.5+.08*j))*height
    ctx.moveTo(left,y)
    ctx.quadraticCurveTo(left+drift*.22,y-height*.63,left+drift,y-height)
    ctx.quadraticCurveTo(left+drift*.35,y-height*.63,left+6*u,y)
    ctx.closePath()
  }
  ctx.fill()
}

export function paintLandscape(ctx,kind,plan,i,t){
  const {width:w,height:h}=plan
  const vertical=h>w,u=Math.min(w,h)/720
  const horizon=h*(vertical?.417:.626),sky=horizon*.92
  const [zenith,blue,peach,far,middle,near,ink,water,light]=hues[kind]
  const night=kind==='stars',wet=kind==='rain',forest=kind==='woods'||wet
  const city=kind==='city'||night&&/城|灯|光污染|街|楼|city/iu.test(plan.slides[0].title)
  const progress=(i+t)/plan.slides.length
  const pan=.027*t+.15*i
  const size=(vertical?87:88)*u*(i%3===1?.67:1)
  const cx=w*(vertical?(i%3===1?.31:.636):.76)+w*.025*t
  const height=kind==='dusk'?.53+progress*.45:kind==='dawn'?.87-progress*.49:.45+(i%3)*.06
  const cy=sky*height
  ctx.save()
  fill(ctx,gradient(ctx,horizon,[[0,zenith],[.53,blue],[.98,peach]]),0,0,w,horizon+1)
  if(night||kind==='dusk'&&progress>.4){
    for(let j=1;j<115;j++){
      const x=fract(rand(j)+.012*t)*w,y=rand(j+155)*sky*.77
      ctx.globalAlpha=(.69+.25*wave(t*.7+j*.37))*(night?1:progress-.23)
      circle(ctx,x,y,u*(rand(j+42)*1.35+.28),'#fffbe8')
      if(j%15===0){
        fill(ctx,'#ffffffb8',x-.5,y-4,1,8)
        fill(ctx,'#ffffff94',x-4,y-.5,8,1)
      }
    }
    ctx.globalAlpha=1
  }
  if(!wet){
    const radius=size*(night?1.6:3.6)
    const glow=ctx.createRadialGradient(cx,cy,size*.5,cx,cy,radius)
    glow.addColorStop(0,'#'+light+(night?'5a':'9c'));glow.addColorStop(1,'#'+light+'00')
    fill(ctx,glow,cx-radius,cy-radius,radius*2,radius*2)
    // Leave diagrams of lunar phases to the dedicated foreground motif.
    if(!night)circle(ctx,cx,cy,size,'#'+light)
  }
  if(!night){
    ctx.fillStyle='#'+light+(wet?'18':'31')
    ctx.beginPath()
    for(let j=0;j<14;j++){
      const x=(fract(rand(100+j)+t*(.018+(j%3)*.014))*1.4-.2)*w
      const y=sky*(.19+.59*rand(28+j)),r=(.03+.13*rand(j))*w
      ctx.moveTo(x-r,y);ctx.quadraticCurveTo(x-r*.2,y-r*.09,x+r,y)
      ctx.quadraticCurveTo(x,y+r*.035,x-r,y)
    }
    ctx.fill()
  }
  hill(ctx,w,horizon*.75,sky*.22,0,pan*.46,far)
  hill(ctx,w,horizon*.859,sky*.184,1,pan,middle)
  hill(ctx,w,horizon*.962,sky*.131,2,pan*1.5,near)
  if(forest){
    trees(ctx,w,horizon*.966,sky*.235,52,2.1*t,near)
    trees(ctx,w,horizon*1.035,sky*.182,37,2.4*t,ink)
  }else if(city)skyline(ctx,w,h,horizon,t*.76,near,light,true)
  if(!night&&!wet&&!forest)birds(ctx,w*(vertical?.17:.48),sky*.41,u,t,ink)
  const level=Math.floor(horizon)
  fill(ctx,gradient(ctx,h,[[0,water],[level/h,water],[vertical?.62:.91,ink],[1,ink]]),0,level,w,h-level)
  for(let j=0;j<58;j++){
    const k=rand(44+j)
    const y=level+1+Math.pow(k,1.6)*h*.185
    const spec=j%3===0&&!wet&&!night
    const x=spec?cx+(rand(j)-.5)*size*1.77+12*wave(t+j):fract(rand(87+j)+.03*wave(t*.48+j))*w
    fill(ctx,'#'+(spec?light+'bc':light+'3e'),x,y,(spec?18:8)+36*rand(j+73),u*(spec?2.6:1.5))
  }
  hill(ctx,w,level+h*.17,h*.068,3,pan*3,ink)
  grass(ctx,0,level+h*.21,u,t,ink,i*3+1,1)
  grass(ctx,w,level+h*.21,u,t,ink,i*3+2,-1)
  if(wet){
    ctx.strokeStyle='#d6f0f969';ctx.lineWidth=1.4*u;ctx.beginPath()
    for(let j=0;j<90;j++){
      const x=fract(rand(j)-t*.16)*w,y=fract(rand(j+881)+t*(3+j%3))*h*.9
      ctx.moveTo(x,y);ctx.lineTo(x-5*u,y+21*u)
    }
    ctx.stroke()
  }
  if(!vertical)fill(ctx,gradient(ctx,w,[[0,ink+'ff'],[.33,ink+'de'],[.65,ink+'00']],true),0,0,w,h)
  fill(ctx,gradient(ctx,h,[[0,ink+'54'],[.2,ink+'00'],[vertical?.41:.55,ink+'00'],[vertical?.58:.98,ink+'ff'],[1,ink+'ff']]),0,0,w,h)
  ctx.restore()
  return {ink,light,paper:'fff9eb',accent:peach}
}
