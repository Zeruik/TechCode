// Presentation and delivery instructions are not part of a teacher's
// explanation. Keep the complete original request for the writer.
const number='(?:[0-9]+|[一二三四五六七八九十两]+)'
const measure=new RegExp(number+'\\s*(?:分钟|秒钟?|页|张|幕)','gu')
const formats=/(?:pptx?|powerpoint|mp4|webm|(?:短|科普)?视频|幻灯片|演示文稿|演示稿|演示文档|短片|图文动画|科普动画)/giu
const technical=/横屏|竖屏|横版|竖版|带(?:有)?(?:旁白|配音|字幕|插图)|静音|无声|科普|(?:再|同时|并|另外)(?:配上?|制作|做|生成|导出)/gu

export function storyTopic(brief){
  const text=brief.brief
  const named=/(?:主题|[主题]名|标题|题目)\s*(?:是|为|叫|[:：])\s*[「“"《]?([^，。！!?？,;；」”"》\n]{2,36})/u.exec(text)
  const book=/《([^《》\n]{2,32})》/u.exec(text)
  let cover=(named?.[1]||book?.[1]||'').trim()
  const audience=/(?:给|面向|向)([^，。,！\s]{0,7}(?:学生|孩子|小朋友|儿童|高中生|初中生|新手|家长|老师|成人|观众|同学))(?:讲解|讲述|介绍|解释|看|讲|听)?/u.exec(text)
  const pieces=text.replace(audience?.[0]||'','').replace(formats,'').replace(measure,'').replace(technical,'')
    .split(/[，。！!,；;\n]/u).map(p=>p.trim()
      .replace(/^(?:(?:请你?|帮我|麻烦你?|给我|替我|直接|我想要|我需要|我要|做|制作|弄|生成|创建|来|写|配|顺便|一?[份个条套段]|关于|主题[为是：:]|讲一讲|讲解|介绍|讲述|讲|的)\s*)+/u,'')
      .replace(/的(?:文稿)?$/u,'').trim()).filter(s=>s.length>1)
  const topic=(cover||pieces.join('，')).replace(/^[《「“"]|[》」”"]$/gu,'')
  if(!cover&&pieces.length===1&&/^(?=.*\p{Script=Han})[\p{Script=Han}a-zA-Z0-9 ·]{3,18}$/u.test(topic)&&
    !/文件|排版|配图|要点|要求|标题|包括|还要|强调|突出|风格|改成|一份|做成|帮我|PPT|汇报|讲解|用一|设计|请|面向/iu.test(topic))cover=topic
  if(cover.length>32||formats.test(cover))cover=''
  formats.lastIndex=0
  const outcome=/(?:变成|变为|转变为|演变成|转化为|成为|长成|做成|制成|发展为|形成)(?:一[个片份颗座棵])?([\p{Script=Han}]{2,8})$/u.exec(topic)?.[1]||''
  return {cover,subject:(topic||text)+(audience?'，面向'+audience[1]:''),outcome}
}

export function storyParts(total){
  const count=total>8?Math.ceil(total/6):1
  return Array.from({length:count},(_,index)=>Math.floor((index+1)*total/count)-Math.floor(index*total/count))
}

// Strict, shallow JSON keeps local writers focused on the actual copy.
export function localWritingSpec({count,start,total,video,duration,cover,previous,lesson,outcome}){
  const words=video?Math.min(28,Math.max(6,Math.floor(duration/total*3.5))):42
  // Some guided decoders force a closing quote at maxLength, even in the
  // middle of a word. Ask for short prose, validate whole sentences in JS.
  const field={type:'string'}
  const item={type:'object',required:['title','body'],additionalProperties:false,
    properties:{title:field,body:field}}
  const schema={type:'object',required:['slides'],additionalProperties:false,properties:{
    slides:{type:'array',minItems:count,maxItems:count,items:item}
  }}
  const span=total===count?'':'整份共'+total+'页，本次仅写第'+(start+1)+'到'+(start+count)+'页。'
  const intro=start?'紧接上文。不重写封面，不重复前面内容。前文标题：'+previous.join('、')+'。':
    cover?'首条标题固定为「'+cover+'」。':'第一条标题直接点明整个主题。'
  const phase=total===count?'':!start?'提出问题，解释背景和关键概念。':
    start+count===total?'展示实际应用、边界和可行的下一步。':'讲清原理与过程，给出例子。'
  const system='用用户的语言写'+(video?'短片':'演示稿')+'，仅输出 JSON，slides 中每项含 title 标题和 body 正文。'+
    span+'严格输出 '+count+' 项。'+phase+(lesson?'严格依据短文，每页讲一个具体步骤。标题写对象，正文解释发生了什么，保持因果和方向，保留初稿的范围和条件，结尾用具体结果，不擅加“完全”“全部”等断言。':'')+
    '具体、连贯。不加页码、口号、统计、医疗推测或占位符。'+
    (video?'每项写一句完整的口语旁白，控制在'+words+'字。':'每项标题简短准确，正文两句互补的短句，共'+words+'字以内。')
  const ending=outcome&&start+count===total?'正文须讲清如何形成「'+outcome+'」，包括产生它的具体过程，不能只在标题提及。':''
  return {system,schema,intro:intro+ending}
}
export function formatLocalSlide(s,video){
  if(typeof s?.body!=='string'||s.bullets!=null)return s
  const lines=video?[s.body]:s.body.split(/(?<=[。！？；])\s*(?=[^”’」』》）])/u).filter(Boolean)
  return {title:s.title,bullets:lines.length<2||lines.length>3?[s.body]:lines}
}

export function storyIssue(slides,{outcome,total,start,lesson=''}){
  const content=[]
  for(const [i,s] of slides.entries()){
    const body=s.bullets.join('')
    content.push(body)
    // Only review the model's own lesson. Preserve quoted and supplied copy.
    if(lesson){
      for(const line of [s.title,...s.bullets]){
        if(/[？?“”]/u.test(line))continue
        for(const claim of line.matchAll(/补满|填满|消耗殆尽|(?:完全|全部|彻底|必然|绝对|一律)[\p{Script=Han}]{0,2}|百分之百|100[%％]|无一例外/gu)){
          const prefix=line.slice(0,claim.index).split(/[，。；、]/u).at(-1)
          if(lesson.includes(claim[0])||/[不未没无难][^，。；、]{0,6}$/u.test(prefix))continue
          return '第 '+(start+i+1)+' 页新增了初稿未支持的“'+claim[0]+'”。只描述变化过程，保留原有程度和范围。'
        }
      }
    }
    if(!/[\p{Script=Han}]/u.test(body))continue
    if(/[、，,：:（《「“‘]/u.test(body.at(-1))||/(?:以及|当中将|于是|通过|因为|从而|或者|随着|但是|可以将|[^有]的|这是|就是|成为|形成了|因而|为了|它会|比如|有助于|取决于|主要有|变成|需要把|以便|之间的|一片|一份|一个|一颗|例如)$/u.test(body))
      return '第 '+(start+i+1)+' 页正文未写完。请使用短而完整的句子。'
    if(/^(?:第[一二三四五六七八九十\d]+页|slide *\d+)[:：]/iu.test(s.title))
      return '请去掉标题里的页码。'
  }
  if(start+slides.length===total&&outcome&&!content.join(' ').includes(outcome))
    return '正文缺少题目要求的最终结果，请写出通向该结果的关键过程。'
  return ''
}

// A small local model can carry an inverted claim from its outline to the
// finished copy. Ask about the quantity without including its proposed sign.
// Only the two equal-length alternatives are editable, never generated prose.
const directions=[
  ['向上','向下','方向',/向上|向下/u],
  ['变亮','变暗','亮度',/变亮|变暗/u],
  ['升高','降低','数值变化',/升高|降低/u]
]
export function directionChecks(slides,subject){
  const checks=[]
  for(const [i,slide] of slides.entries()){
    for(const [j,text] of [slide.title,...slide.bullets].entries()){
      if(!i&&!j||text.length>54||subject.includes(text)||
        /[“”《》「」？?!！\d]|误|以为|不|未|无|非|并非|避免|若|如果|先|再|反而|而是|可能|假设|但是|否则|相比|越来越|(?:升高|降低|向上|向下|变亮|变暗).*?(?:升高|降低|向上|向下|变亮|变暗)/u.test(text))continue
      for(const [a,b,quantity,pattern] of directions){
        const match=pattern.exec(text)
        if(!match)continue
        const original=match[0],alternative=original===a?b:a
        const prefix=text.slice(0,match.index).split(/[，。、；：]/u).at(-1)
        if(prefix.length<2||subject.includes(prefix+original))continue
        const suffix=text.slice(match.index+2).split(/[，。、；：]/u)[0]
        const scope=quantity==='方向'&&/生长|发育|萌发|种皮|生根|发芽|植物/u.test(subject+text)?'生长方向':quantity
        const question=subject.split('，面向')[0]+'。'+prefix+'____'+suffix+'。只判断'+scope
        checks.push({i,j,text,question,original,alternative,choices:[a,b,'未知']})
        if(checks.length>=2)return checks
      }
    }
  }
  return checks
}
export function directionDecision(probe,response){
  const {original,alternative,text}=probe
  const answer=response?.answers
  const fact=response?.reason
  if(!Array.isArray(answer)||answer.length!==1||typeof fact!=='string'||!fact.trim())return
  if(answer[0]===original)return text
  if(answer[0]!==alternative||fact.includes(original))return
  const support={
    向上:/向上|朝上/u,向下:/向下|朝下/u,
    变亮:/变亮|亮度(?:增加|上升|增大|升高|提高)/u,变暗:/变暗|亮度(?:减少|降低|下降)/u,
    升高:/升高|上升/u,降低:/降低|下降/u
  }
  if(support[alternative].test(fact))return text.replace(original,alternative)
}
