// One vector vocabulary for editable DrawingML and for the motion canvas.
// No browser navigation, font downloads, remote assets or executable markup.
const palettes={
  field: ['103C34','F4F4E6','C7E484','4C9278','FFB45B','DDEACF','29594F'],
  orbit: ['121C36','F2F5FC','A9CDFF','516FC3','FFA47F','DEE5FA','314467'],
  tide:  ['003B4A','EEF9F8','91E8DB','16899A','FFB578','CFECEC','17586C'],
  ember: ['392021','FFF5E9','FFD494','C75B3D','FA9472','F4E1CD','713C32'],
  ink:   ['202334','F8F6F0','D6E780','7276B5','F49E78','E8E5F2','4A4C69']
}
const themes=[
  ['ember',/日[落出]|夕阳|傍晚|晚霞|落日|朝霞|黄昏|霞光|暮色|sunrise|sunset|dusk/iu],
  ['field',/种子|森林|树|园艺|农田|环保|生物|绿[色调]|生态|植物|自然|地球|气候|forest|seed|nature|plant|garden/iu],
  ['orbit',/天空|天文|星|宇宙|月球|月亮|月相|光污染|太空|行星|科技|人工智能|蓝[色调]|芯片|数据|网络|编程|算法|space|moon|star|robot|science/iu],
  ['tide',/水|海洋|海岸|河流|航海|降雨|ocean|river|water/iu],
  ['ember',/历史|艺术|美食|传统|文化|非遗|节日|春节|红[色调]|橙[色调]|烹饪|火山|history|food|festival/iu]
]
export const paletteFor=(brief,slides)=>themes.find(([,re])=>re.test(brief))?.[0]||
  themes.find(([,re])=>re.test(slides[0].title))?.[0]||'ink'
export function colors(key){
  const [ink,paper,light,medium,sun,soft,muted]=palettes[key]||palettes.ink
  return {ink,paper,light,medium,sun,soft,muted}
}
// Match the subject of this scene first. Theme sets color, never an
// implied object (a space palette doesn't imply that a slide is about Saturn).
const illustrations=[
  ['sunset',/日[落出]|夕阳|傍晚|晚霞|落日|朝霞|黄昏|霞光|暮色|sunrise|sunset|dusk/iu],
  ['place',/在哪[里儿]?|集合点|集合地|会合|地点|地址|路线|目的地|出发地|坐标|怎么走|location|meeting point/iu],
  ['clock',/钟表|时间|准时|时刻|计时|分[钟秒]|几点|时段|计时器|开场|\btime\b|clock|minutes?/iu],
  ['sketch',/画画|画笔|画图|水彩|绘画|画布|画下|写生|涂鸦|画板|速写|sketch|drawing|paint(?:ing)?/iu],
  ['phases',/月相|朔望|盈亏|圆缺|新月|满月|上弦|下弦|lunar phases?|moon phases?/iu],
  ['moon',/月球|月亮|月光|月面|月牙|嫦娥|\b(?:moon|lunar)\b/iu],
  ['prism',/光谱|折射|色散|彩虹|棱镜|波长|光学|prism|spectrum|rainbow/iu],
  ['diffuse',/散射|光幕|反射|光晕|粒子|微粒|光束|气溶胶|辐射|scatter|ray paths?/iu],
  ['swatch',/配色|冷暖|色彩|暖色|冷色|色相|色调|调色板|颜色|明度|饱和度|colou?rs?|palette/iu],
  ['contrast',/明暗|暗夜|对比度|亮度|辨识|能见度|可见性|背景光|亮暗|contrast|visibility/iu],
  ['lamp',/光污染|光害|灯光|灯具|灯罩|路灯|照明|眩光|灯火|人造光|light pollution|lamp|lighting/iu],
  ['stargaze',/夜空|望远镜|星光|看星|星空|夜观|观星|天文台|银河|天文学|星星|stargaz|telescope|night sky/iu],
  ['planet',/土星|行星|太空|宇宙|太阳系|planet|saturn|galaxy/iu],
  ['insect',/昆虫|蝴蝶|蜜蜂|授粉|花粉|飞蛾|蝉|insect|butterfl|pollinat/iu],
  ['seed',/种皮|播种|休眠|胚芽|种子.{0,6}(?:土|水|睡|醒)|萌发|种子内部|seed coat|germinat/iu],
  ['rain',/降水|下雨|雨滴|雨水|雨云|雨季|降雨|浇水|冰雹|云层|rain(?:fall)?|clouds?/iu],
  ['soil',/土壤|下渗|渗透|蓄水|海绵|积水|地下水|土层|排水|灌溉|soil|drainage/iu],
  ['fruit',/种子传播|传播种子|繁衍|果实|结果子|结籽|浆果|松果|果核|果树|果肉|fruit[s ]|dispersal/iu],
  ['roots',/根系|扎根|树根|根部|生根|根毛|吸收养分|根须|root[s ]/iu],
  ['grove',/树林|森林|绿洲|林地|forest|woods/iu],
  ['tree',/大树|棵树|树苗|树冠|树木|树干|枝叶|绿荫|成树|树梢|落叶|trees?/iu],
  ['sprout',/幼树|发芽|幼苗|嫩芽|作物|植物|花园|光合|生长|绿叶|叶片|sprout|seedling|plant|garden/iu],
  ['seed',/种子|\bseeds?\b/iu],
  ['city',/建筑|城市|市场|经济|行业|街|都市|人口|企业|产业|商业|city|urban|business/iu],
  ['sea',/海洋|河流|航行|海岸|海面|波浪|海浪|帆船|ocean|river|coast|waves?/iu],
  ['book',/读书|学习|实验|观察|课后|阅读|文献|教育|书籍|记录|图书馆|笔记|作业|阅读|book|learn|notes?/iu],
  ['calendar',/日历|工期|排期|日程|周期计划|季度计划|进度表|交付日期|倒计时|截止|日程表|calendar|deadline|schedule/iu],
  ['team',/团队|小组|分工|人员|伙伴|同事|人力|招聘|员工|team|people|audience/iu],
  ['shield',/安全|保障|保护|防护|隐私|防范|合规|风险|security|safety|protect|risk/iu],
  ['network',/网络|模型|关系|技术|信息|系统|智能|芯片|计算机|协作|协同|数据|连接|通信|network|technology|connect/iu],
  ['process',/流程|步骤|循环|演变|路径|过程|进程|阶段|进度|路线|迭代|阶段|时间线|发展|process|steps?|timeline|workflow/iu],
  ['focus',/检查|分辨|定位|搜寻|探索|问题|分析|比较|对比|证据|调查|研究|inspect|search|check|review|study/iu],
  ['compass',/前行|出发|旅行|方向|旅程|行动|启程|目标|规划|未来|航海|指南|计划|guide|travel|journey|goal|action/iu],
  ['sunrise',/朝阳|山峦|山脉|mountain/iu]
]
export function imageFor(slide,i,total,key){
  const match=text=>illustrations.filter(([,re])=>re.test(text)).map(([name])=>name)
  const primary=match(slide.title)
  const choices=[...new Set([...primary,...match((slide.bullets||[]).join(' '))])]
  const name=primary.length===1?primary[0]:choices[i%Math.max(1,primary.length||choices.length)]
  return name||['ribbons','process','focus','compass'][i%4]
}

// Coordinates in a 400 × 400 artboard. p is continuous scene time. Motion
// is computed at the render timestamp, independent of playback speed or load.
export function illustration(kind,key,x,y,size,p=0){
  const {ink,paper,light,medium,sun,soft,muted}=colors(key)
  const a=[],k=size/400,t=p*2*Math.PI
  function shape(type,l,u,w,h,color,points){
    a.push({type,x:x+l*k,y:y+u*k,w:w*k,h:h*k,color,...(points?{points}:{})})
  }
  const oval=(cx,cy,rx,ry,color)=>shape('ellipse',cx-rx,cy-ry,rx*2,ry*2,color)
  const disk=(cx,cy,r,color)=>oval(cx,cy,r,r,color)
  const rect=(l,u,w,h,color)=>shape('rect',l,u,w,h,color)
  function poly(points,color){
    const xs=points.map(v=>v[0]),ys=points.map(v=>v[1])
    const l=Math.min(...xs),u=Math.min(...ys),w=Math.max(...xs)-l,h=Math.max(...ys)-u
    if(w>0&&h>0)shape('poly',l,u,w,h,color,points.map(([x,y])=>[(x-l)/w,(y-u)/h]))
  }
  const line=(a,b,c,d,w,col)=>{
    const n=Math.hypot(c-a,d-b),dx=(d-b)*w/2/n,dy=(a-c)*w/2/n
    poly([[a+dx,b+dy],[c+dx,d+dy],[c-dx,d-dy],[a-dx,b-dy]],col)
  }
  const glint=(cx,cy,r,col)=>poly(Array.from({length:8},(_,j)=>{
    const q=j%2?r*.25:r
    return [cx+q*Math.cos(j*Math.PI/4),cy+q*Math.sin(j*Math.PI/4)]
  }),col)
  const stars=()=>{
    for(let j=0;j<15;j++){
      const theta=j*2.4+t*.03,r=132+j%4*15
      glint(200+r*Math.cos(theta),200+r*Math.sin(theta),5+3*Math.sin(t+j),j%3?light:sun)
    }
  }
  if(kind==='sunset'){
    disk(200,193,164,muted)
    disk(218,160+36*p,84,sun)
    rect(68+20*p,130,100,6,light)
    rect(235-12*p,106,86,3,paper)
    poly([[35,231],[108,169],[202,232],[278,191],[371,233]],medium)
    poly([[32,231],[111,206],[175,230],[315,175],[370,231]],ink)
    rect(22,231,356,8,light)
    for(let i=0;i<7;i++){
      const h=114-i*13
      rect(216-h/2+16*Math.sin(t+2*i),252+i*13,h,4,i%2?light:sun)
    }
    for(let i=0;i<3;i++){
      const x=115+i*41,y=83-i*14+6*Math.cos(t+i)
      poly([[x-15,y-6],[x,y],[x+16,y-8],[x,y+6]],paper)
    }
  }else if(kind==='place'){
    const lift=6*Math.sin(t)
    poly([[78,202],[153,228],[248,203],[324,226],[361,321],[250,298],[151,331],[42,299]],paper)
    poly([[153,228],[248,203],[250,298],[151,331]],light)
    line(96,243,297,295,9,medium)
    line(112,319,300,222,9,medium)
    oval(200,265,34,9,ink)
    poly([[141,147+lift],[259,147+lift],[200,247+lift]],sun)
    disk(200,119+lift,66,sun)
    disk(200,119+lift,31,ink)
    disk(200,119+lift,19,paper)
  }else if(kind==='clock'){
    disk(200,202,159,medium)
    disk(200,202,143,paper)
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6
      line(200+112*Math.cos(a),202+112*Math.sin(a),200+128*Math.cos(a),202+128*Math.sin(a),i%3?4:8,ink)
    }
    line(200,202,151,159,15,ink)
    line(200,202,200+99*Math.sin(t*.2),202-99*Math.cos(t*.2),10,ink)
    line(200,202,200+107*Math.sin(t),202-107*Math.cos(t),4,medium)
    disk(200,202,15,sun)
  }else if(kind==='sketch'){
    rect(80,72,265,256,medium)
    rect(67,60,265,256,paper)
    rect(90,93,217,194,soft)
    disk(236,155,39,sun)
    poly([[90,226],[161,155],[239,246],[307,203],[307,287],[90,287]],medium)
    poly([[90,255],[227,216],[307,246],[307,287],[90,287]],muted)
    for(let i=0;i<6;i++)rect(110+i*36,44,11,39,light)
    const dx=14*Math.sin(t)
    poly([[194+dx,310],[321+dx,132],[354+dx,156],[227+dx,334]],sun)
    poly([[194+dx,310],[227+dx,334],[183+dx,358]],light)
    poly([[186+dx,345],[198+dx,350],[183+dx,358]],ink)
  }else if(kind==='moon'||kind==='phases'){
    disk(200,187,162,muted)
    stars()
    function phase(cx,cy,r,f){
      disk(cx,cy,r+1,medium)
      disk(cx,cy,r,ink)
      const edge=[],limb=[],k=Math.cos(Math.PI*2*f)
      for(let j=0;j<=48;j++){
        const theta=Math.PI*(j/48-.5),y=cy+r*Math.sin(theta)
        const dx=r*Math.cos(theta)*(f>.5?-1:1)
        edge.push([cx+dx*k,y]);limb.push([cx+dx,y])
      }
      if(f>.001&&f<.999)poly([...limb,...edge.reverse()],paper)
    }
    if(kind==='phases'){
      phase(200,149,103,p ? .08+.84*p : .34)
      rect(40,287,320,60,ink)
      for(let j=0;j<5;j++)phase(76+62*j,316,21,j*.25)
    }else{
      phase(200,194,134,.31+.07*Math.sin(t*.5))
      for(const [l,h,r] of [[231,115,20],[274,170,12],[224,259,26],[257,233,8],[293,215,18]])
        disk(l,h,r,soft)
    }
  }else if(kind==='diffuse'){
    disk(200,200,171,muted)
    const center=200+7*Math.sin(t)
    const beams=[[326,93],[167,60],[120,166],[66,226],[326,249],[200,344]]
    for(const [j,[bx,by]] of beams.entries()){
      const a=j*.87+t*.65,fx=bx+11*Math.cos(a),fy=by+11*Math.sin(a)
      const glow=.2+.74*((p+j/beams.length)%1)
      line(center,193,fx,fy,j===0?6:3,medium)
      disk(center+(fx-center)*glow,193+(fy-193)*glow,7,j%2?sun:paper)
    }
    for(const [x,y] of [[144,115],[248,95],[75,181],[242,305],[319,177],[201,270]])disk(x,y,7,medium)
    line(60,321,center,193,14,light)
    line(38,304,82,344,19,paper)
    disk(center,193,30,sun);glint(center,193,20,paper)
  }else if(kind==='contrast'){
    for(let j=0;j<2;j++){
      const bx=j?208:32,fg=j?light:paper
      rect(bx,56,160,284,j?muted:light)
      for(let k=0;k<12;k++){
        const x=bx+22+(k*61)%118,y=78+(k*47)%182
        glint(x,y,3+3*(k%3)+Math.cos(t+k),j&&k%3===0?sun:fg)
      }
      poly([[bx,258],[bx+34,234],[bx+86,281],[bx+125,242],[bx+160,276],[bx+160,340],[bx,340]],j?medium:soft)
      poly([[bx,285],[bx+68,264],[bx+97,295],[bx+160,267],[bx+160,340],[bx,340]],j?ink:medium)
    }
    line(32,340,368,340,4,paper)
  }else if(kind==='prism'){
    disk(200,200,170,muted)
    poly([[100,294],[200,84],[300,294]],soft)
    poly([[127,277],[200,120],[273,277]],ink)
    line(28,231,150,194,9,paper);line(150,194,252,199,8,paper)
    for(const [i,col] of [sun,light,medium].entries()){
      const h=168+i*49+6*Math.sin(t+i)
      line(250,199,368,h,9,col)
      disk(368,h,8,col)
    }
  }else if(kind==='swatch'){
    disk(200,202,168,muted)
    for(let j=0;j<4;j++){
      const angle=-.21+j*(.44+.048*Math.sin(t)),c=Math.cos(angle),s=Math.sin(angle)
      const pt=(x,y)=>[108+c*x+s*y,289+s*x-c*y]
      poly([pt(-35,-35),pt(35,-35),pt(35,223),pt(-35,223)],paper)
      for(let k=0;k<3;k++){
        const u=26+k*65
        poly([pt(-28,u),pt(28,u),pt(28,u+59),pt(-28,u+59)],[soft,light,medium,sun][(k+j)%4])
      }
    }
    disk(108,289,13,ink);disk(108,289,6,sun);glint(306,80,25,paper)
  }else if(kind==='lamp'){
    disk(201,192,164,muted)
    glint(107,87,9,light);glint(263,59,13,sun);glint(306,109,5,light)
    rect(72,123,13,220,light);rect(72,116,149,12,light)
    rect(205,116,12,40,light)
    const d=27+14*Math.sin(t)
    poly([[180,168],[242,168],[304+d,311],[118-d,311]],medium)
    poly([[185,169],[237,169],[262,312],[160,312]],light)
    oval(211,316,114,14,sun);disk(211,168,17,sun)
    poly([[154,168],[179,136],[243,136],[268,168]],paper)
    rect(32,343,335,6,medium);rect(48,332,61,11,paper)
  }else if(kind==='stargaze'){
    disk(200,185,162,muted);stars()
    const delta=12*Math.sin(t)
    glint(321,70+delta,27,sun)
    for(const x of [89,190,289])line(186,223,x,350,8,x===190?medium:light)
    line(85,258,283,134+delta,39,light)
    line(181,198,283,134+delta,55,paper)
    line(274,132+delta,304,175+delta,15,sun)
    line(64,269,112,239,14,paper);disk(185,222,19,sun);disk(185,222,9,ink)
  }else if(kind==='soil'){
    disk(200,183,156,muted)
    rect(44,185,312,35,light);rect(44,220,312,77,medium);rect(44,297,312,44,muted)
    for(let j=0;j<9;j++){
      const x=65+j*33
      oval(x,307+(j%2)*18,12,6,j%3?light:medium)
      if(j%2===0)continue
      line(x,199,x,286,4,light)
      const y=209+64*((j*.25+p)%1)
      poly([[x-9,y],[x,y+12],[x+9,y]],paper)
    }
    for(let j=0;j<3;j++){
      const x=104+j*96,y=98-27*(j%2)+6*Math.sin(t+j)
      line(x,185,x,y,8,sun)
      poly([[x,149],[x-39,132],[x-44,100],[x-9,114]],light)
      poly([[x,133],[x+32,115],[x+38,86],[x+8,101]],paper)
    }
  }else if(kind==='fruit'){
    disk(200,185,154,muted)
    line(201,182,220,75,13,paper)
    poly([[210,110],[163,109],[127,59],[175,65]],light)
    poly([[216,91],[265,54],[306,61],[268,95]],medium)
    for(const x of [167,233])oval(x,219,81,97,sun)
    for(const x of [181,219])oval(x,220,54,75,paper)
    oval(181,225,8,15,ink);oval(219,225,8,15,ink)
    glint(88,131,18+5*Math.cos(t),paper);glint(323,284,12+4*Math.sin(t),light)
    oval(204,348,119,8,medium)
  }else if(kind==='insect'){
    disk(200,198,156,muted)
    const wing=.96-.16*Math.cos(2*t)
    for(const sign of [-1,1]){
      const u=sign*wing
      oval(200+90*u,149,83*wing,70,sun)
      oval(200+66*u,252,60*wing,55,light)
      oval(200+98*u,143,56*wing,46,ink)
      disk(200+113*u,130,19,light);disk(200+76*u,259,15,medium)
      line(200,124,200+26*sign,65,4,paper)
      disk(200+26*sign,65,6,paper)
    }
    oval(200,206,13,96,paper);disk(200,128,16,sun)
  }else if(kind==='seed'||kind==='roots'||kind==='tree'||kind==='rain'){
    disk(200,182,159,muted)
    oval(200,324,180,35,medium)
    if(kind==='rain'){
      for(let i=0;i<5;i++){
        const x=98+49*i
        for(let j=0;j<3;j++){
          const y=170+((p*149+41*i+52*j)%157)
          line(x,y-12,x-5,y+3,6,j%2?light:paper)
        }
      }
      for(const [cx,cy,r] of [[110,125,45],[182,97,64],[241,109,53],[294,135,35]])
        disk(cx+Math.sin(t)*6,cy,r,paper)
      rect(104+Math.sin(t)*6,107,191,63,paper)
      oval(210,332,75+21*Math.sin(t),12,light)
      oval(210,331,66+21*Math.sin(t),8,medium)
    }else if(kind==='tree'){
      const dx=5*Math.sin(t)
      line(200,320,200+dx,97,19,sun)
      for(let j=0;j<7;j++){
        const a=j*Math.PI*2/7,x=200+dx+103*Math.sin(a),y=167-79*Math.cos(a)
        line(200,245,x,y,10,sun)
        disk(x,y,57,j<4?light:medium)
      }
      disk(198+dx,152,74,paper);disk(162+dx,169,52,light)
      oval(201,325,72,8,ink)
    }else{
      rect(47,203,306,113,medium)
      oval(199,204,153,14,light)
      for(let j=0;j<10;j++)disk(80+26*j,241+(j*31)%61,3+j%3,muted)
      if(kind==='seed'){
        const drop=65+75*p
        poly([[175,drop-31],[157,drop],[193,drop]],paper);disk(175,drop,18,paper)
        oval(201,213,65,43,sun);oval(205,205,55,34,soft)
        oval(216,202,39,29,sun)
        line(164,215,149,244+p*25,7,light)
        line(149,244+p*25,165,265+34*p,6,light)
      }else{
        for(const x of [92,140,182,229,268,312]){
          line(201,204,x,268,6,paper)
          line(x,268,x-14,311,4,light)
          line(x,268,x+15,290,3,paper)
        }
        const q=7*Math.sin(t)
        line(201,206,201+q,106,8,light)
        oval(153+q,116,51,26,light);oval(242+q,90,48,25,paper)
      }
    }
  }else if(kind==='focus'||kind==='compass'||kind==='process'){
    disk(200,200,166,muted)
    if(kind==='focus'){
      const x=166+15*Math.sin(t),y=163+10*Math.cos(t)
      line(x,y,316,311,31,sun);disk(x,y,97,light);disk(x,y,82,ink)
      line(x-46,y,x-13,y+31,10,light);line(x-14,y+32,x+46,y-32,10,light)
    }else if(kind==='compass'){
      disk(200,200,137,medium);disk(200,200,121,ink)
      for(let j=0;j<16;j++)disk(200+137*Math.sin(j*Math.PI/8),200+137*Math.cos(j*Math.PI/8),j%4?2:5,paper)
      const angle=.58+.16*Math.sin(t),X=Math.sin(angle),Y=Math.cos(angle)
      for(const sign of [-1,1])poly([[200-23*Y,200-23*X],[200+102*sign*X,200-102*sign*Y],[200+23*Y,200+23*X]],sign<0?light:sun)
      disk(200,200,11,paper);disk(200,200,5,muted)
    }else{
      line(69,252,194,129,8,medium);line(194,129,325,220,8,medium)
      for(const [j,l,h] of [[0,69,252],[1,194,129],[2,325,220]]){
        disk(l,h,45,ink);disk(l,h,34,j===1?sun:light)
        disk(l,h,13+6*Math.cos(t-j*2),ink)
      }
    }
  }else if(kind==='planet'){
    for(let j=0;j<16;j++){
      const u=j*2.4,r=165+j%4*8
      glint(200+Math.cos(u)*r,200+Math.sin(u)*r,3+(j%3)*2+Math.sin(t+j),j%3?light:sun)
    }
    const orbit=(from,to,col)=>poly([...Array.from({length:37},(_,j)=>[j,1]),...Array.from({length:37},(_,j)=>[36-j,.94])].map(([j,m])=>{
      const q=from+(to-from)*j/36
      return [200+181*m*Math.cos(q),201-59*m*Math.cos(q)+44*m*Math.sin(q)]
    }),col)
    orbit(Math.PI,2*Math.PI,light)
    disk(200,200,124,medium);disk(175,179,94,light)
    disk(193,193,91,medium);disk(163,120,10,paper)
    orbit(0,Math.PI,sun)
    disk(200+163*Math.cos(t*.4),200+151*Math.sin(t*.4),14,sun)
  }else if(kind==='grove'||kind==='sprout'){
    disk(195,182,169,muted)
    disk(275,107-9*Math.sin(t*.5),50,sun)
    for(let j=0;j<3;j++)rect(50+j*35+6*Math.sin(t+j),92+j*13,48-j*7,3,soft)
    if(kind==='grove'){
      for(const [n,cx,base,r,h,col] of [[1,78,292,52,144,medium],[2,294,283,67,132,light],[3,201,306,68,218,light],[4,117,307,49,99,paper],[5,330,332,40,92,medium]]){
        const lean=Math.sin(t+n)*2
        rect(cx-4,base-54,8,82,ink)
        poly([[cx-r,base],[cx+lean,base-h],[cx+r,base]],col)
        poly([[cx,base],[cx+lean,base-h],[cx+r,base]],n%2?medium:muted)
      }
    }else{
      const stem=202+4*Math.sin(t)
      line(201,322,stem,145,9,light)
      const leaf=(cx,cy,dx,dy,col)=>{
        const v=[]
        for(let i=0;i<40;i++){
          const u=i/20,q=u>1?2-u:u,bend=Math.sin(q*Math.PI)*.24*(u>1?-1:1)
          v.push([cx+dx*q+dy*bend,cy+dy*q-dx*bend])
        }
        poly(v,col);line(cx,cy,cx+dx*.68,cy+dy*.68,3,muted)
      }
      leaf(stem,245,-138,-103-8*Math.sin(t),light)
      leaf(stem,204,120,-64+7*Math.cos(t),medium)
      leaf(stem,168,-50,-95+6*Math.sin(t),paper)
      leaf(stem,264,82,-39+5*Math.cos(t),light)
    }
    oval(202,338,181,32,medium);oval(183,346,155,20,light)
    oval(114,343,43,6,medium);oval(249,352,31,4,medium)
  }else if(kind==='sea'||kind==='sunrise'||kind==='city'){
    disk(200,188,165,muted);disk(238,131-12*Math.sin(t*.5),74,sun)
    if(kind==='city'){
      for(let j=0;j<8;j++){
        const h=75+(j*67)%121,l=34+j*42
        rect(l,304-h,39,h,j%3===0?medium:ink)
        for(let v=0;v<3;v++)rect(l+8,315-h+v*17,12,5,v===1?sun:light)
      }
    }else if(kind==='sea'){
      const m=9*Math.sin(t)
      poly([[110+m,246],[267+m,246],[236+m,277],[138+m,277]],sun)
      poly([[180+m,230],[180+m,102],[95+m,230]],paper)
      poly([[191+m,230],[191+m,132],[258+m,230]],light)
    }else{
      poly([[16,299],[148,100],[300,299]],light)
      poly([[148,100],[160,299],[300,299]],medium)
      poly([[140,302],[282,171],[380,302]],ink)
    }
    for(let j=0;j<4;j++)poly([...Array.from({length:38},(_,v)=>[15+v*10,275+j*22+Math.sin(v*.28+t+j)*9]),[385,362],[15,362]],[light,medium,ink,light][j])
  }else if(kind==='book'){
    const y=115+13*Math.cos(t*.5)
    disk(200,180,154,muted)
    poly([[22,131],[195,190],[378,131],[378,321],[200,368],[22,321]],sun)
    poly([[34,y],[197,166],[197,348],[34,308]],paper)
    poly([[203,166],[366,99],[366,308],[203,348]],light)
    for(let i=0;i<4;i++){
      line(61,y+47+i*26,160,191+i*25,5,medium)
      line(232,195+i*26,331,159+i*27,5,muted)
    }
    glint(190,87,40+5*Math.sin(t),sun);glint(265,54,18,light)
  }else if(kind==='shield'){
    disk(200,200,166,muted)
    for(const [d,col] of [[1,light],[.83,ink],[.68,medium]]){
      poly([[0,-158],[129,-101],[112,56],[72,108],[0,162],[-72,108],[-112,56],[-129,-101]].map(([a,b])=>[200+a*d,200+b*d]),col)
    }
    line(151,187,188,224,17,paper);line(181,227,255,153,17,paper)
    glint(316,68,21+6*Math.sin(t),sun)
  }else if(kind==='team'){
    disk(200,193,173,muted)
    for(const [x,y,r,col] of [[97,159,33,sun],[303,159,33,medium],[200,129,49,light]]){
      const h=y+6*Math.sin(t+x)
      disk(x,h,r+7,ink);disk(x,h,r,col)
      disk(x,h+3*r,1.7*r,ink);disk(x,h+3*r,1.48*r,col)
      rect(x-1.48*r,h+3*r,2.96*r,312-h-3*r,col)
    }
    rect(43,312,315,52,ink);rect(74,338,252,5,paper)
  }else if(kind==='calendar'){
    rect(49,83,302,257,soft);rect(49,83,302,65,medium)
    for(const x of [115,285])rect(x-10,51,20,62,sun)
    for(let j=0;j<15;j++){
      const x=92+(j%5)*54,y=185+Math.floor(j/5)*55
      if(j===8){
        disk(x,y,22+2*Math.sin(t),ink);line(x-12,y,x-2,y+10,4,light);line(x-4,y+10,x+13,y-10,4,light)
      }else rect(x-10,y-10,20,20,j%5?muted:medium)
    }
  }else if(kind==='network'){
    disk(200,200,170,muted)
    for(let i=0;i<6;i++){
      const v=i*Math.PI/3+t*.085,bx=200+142*Math.sin(v),by=200+142*Math.cos(v)
      line(200,200,bx,by,5,medium);disk(bx,by,18+i%2*8,i%2?light:sun)
    }
    disk(200,200,68,light);disk(200,200,44,ink);glint(200,200,27,sun)
  }else{
    for(let j=0;j<6;j++){
      const l=124+29*j,u=274-29*j+6*Math.sin(j+t)
      disk(l,u,107,[sun,light,medium][j%3]);disk(l,u,79,ink)
    }
    glint(97,87,40,sun);glint(325,312,22,light)
  }
  return a
}
