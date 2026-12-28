import {hasSecret} from './providers.mjs'
import {scopePdfs} from './attachments.mjs'
import {arrangeMaterial} from './studio-material.mjs'

const presentation=/(?:\b(?:pptx?|powerpoint)(?![a-z_])|幻灯片|演示文稿|演示稿|演示文档)/iu
const movie=/(?:短?视频|短片|图文动画|科普动画|\b(?:mp4|webm|video)\b)/iu
const fresh=/^(?:请你?|麻烦你?)?\s*(?:(?:帮我|给我|替我|直接|我想让你|我需要你|我想要|我要|我需要)\s*){0,3}(?:制作|做(?:一做)?|生成|创建|新建|导出|来|整|弄|写|(?:我要|给我|我需要|我想要|来)(?=一?[个份套段条]))(?!法|的|好后|之前)|^(?:please\s+)?(?:create|generate|make|build|produce|design)\b/iu
const excluded=/[\r\n\\?？]|https?:|[\/][a-z]|[\u202a-\u202e\u2066-\u2069]|不(?:用|许|要|做|需要|得|必|想|急|生成|写|可以|准|是)|(?:先|暂时)?别(?:做|写|生成|保存|创建|急)|拒绝|禁止|无需|打住|作罢|算了|取消|给个意见|先别|暂不|只讨论|别动|先聊|勿|免得|不要动手|未授权|帮我想想|先.{0,7}(?:确认|问|给我看|讨论|规划|说明)|等我|确认后|批准后|稍后|如果|假如|是否|能否|只要|仅(?:需|要|做|输出)|提纲|大纲|脚本|分镜|配音稿|文案|教程|讲稿|方案|文章|脚手架|设计思路|提示词|流程说明|具体步骤|能做什么|能做哪些|可以做什么|能干什么|示例代码|方法|建议|说明书|实物照片|手把手|模仿|翻拍|重制|技能|插件|工具|操作电脑|用浏览器|联网|搜索|找资料|查(?:阅|找|一下)|最新|实时|引用|参考|资料来源|定时|命令|代码|模板|先读|读取|上传|原文件|覆盖|合并|另存|替换|重试|删除|发给|发送给|发到|同步到|发布|现有|已有|素材|项目里|本地文件|插入|照片|实拍|真人|配乐|配音稿|旁白稿|音频|音乐|剪辑|拼接|转码|裁剪|屏幕录制|录屏|[0-9]+[×x*][0-9]+|\b(?:4k|1080p|gif|avi|mov|word|docx?|excel|xlsx?|python|draft|template|script|storyboard|code|outline|only|don't|not|without|music|edit|delete|upload|download|send|publish|search|online|file[s]? from|use the|from (?:my|the)|latest|images?|photo|stock)\b/iu
const previous=/^(?:请)?(?:帮我|给我|直接)?(?:把|将|用)?(?:上面|刚才|刚刚|之前|这|上一轮)(?:的|生成的|做的|那份|这份|一份|那套|这个|这套|份|个|\s)*(?:pptx?|演示文稿|幻灯片)(?:再|也|\s)*(?:转成|做成|改成|变成|制作成|生成|导出为|做|制作)/iu
const digits='零一二三四五六七八九'
function number(s){
  if(/^\d+$/.test(s))return Number(s)
  s=s.replaceAll('两','二')
  if(s==='十')return 10
  if(s.length===1)return digits.indexOf(s)
  const pair=/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/u.exec(s)
  return pair?(digits.indexOf(pair[1])||1)*10+digits.indexOf(pair[2]):NaN
}
const amount=/([0-9]+|[一二三四五六七八九十两]+)\s*(分钟|分(?:钟)?视频|秒钟?|页|张|幕|s(?:ec(?:onds?)?)?\b|minutes?\b|slides?\b|pages?\b)/giu
const fileName=/^(?!con\.|prn\.|nul\.|aux\.|(?:com|lpt)\d\.)[\p{L}\p{N}][\p{L}\p{N} _（）-]{0,78}\.(?:pptx|mp4|webm)$/iu
export const validStudioName=s=>fileName.test(s)&&!hasSecret(s)
// The prompt comes from a user turn. An agent reply alone must never open
// a pending write, select a project, grant access or extend its own lifetime.
export function sameSource(c,last){
  return !!last&&last.status==='done'&&!last.originProject&&!last.borrowed&&!last.transferred&&
    !last.omitMemory&&!last.timer&&!last.companion&&!last.worker&&!last.phonePlan&&!last.inserts?.length&&
    !c.queued&&!c.borrowed&&!c.originProject&&!c.transferred&&!c.omitMemory&&last.model===c.model&&
    (!last.sourceProvider||last.sourceProvider===c.provider)&&(!last.provider||last.provider===c.provider)
}
// One page, one text object, one new file. Quoted text is data. Never
// resolve a relative reference by searching the project for a similar name.
function revision(c){
  const last=c.turns?.at(-2)
  if(!last?.items?.some(i=>i.verifiedSlides||i.video?.sourceDeck)||c.media?.length||c.mediaInput?.length)return
  const m=/^(?:请你?|麻烦你?)?(?:帮我|给我|直接)?(?:把|将)?\s*(?:(?:(?:刚才|刚刚|上面|之前|上轮)(?:生成|做)?的?|这|那)?(?:份|套|个)?\s*(?:pptx?|演示稿|幻灯片|演示文稿)\s*的?\s*)?第\s*([\d一二三四五六七八九十两]{1,3})\s*[页张]\s*的?\s*(标题|第\s*([\d一二三四五六七八九十两]{1,3})\s*(?:条|个|点)(?:要点|正文|内容)?)\s*(?:替换|修改|改|换|写)(?:成|为)\s*(.+?)\s*(?:[，,]\s*另存(?:一份|副本|为副本)?)?[。！!]?$/iu.exec(c.prompt.trim())
  if(!m)return
  const quoted=/^(?:「([^「」]+)」|“([^“”]+)”|"([^"]+)"|《([^《》]+)》)$/u.exec(m[4])
  if(!quoted&&(!/^[\p{L}\p{N}·（）() -]{1,88}$/u.test(m[4])||/并|顺便|然后|接着|另存|覆盖|再|是否|是不是|可以吗|好么|吗$|行不行|不要|别动/u.test(m[4])))return
  const text=quoted?quoted.slice(1).find(Boolean):m[4]
  const page=number(m[1]),bullet=m[3]?number(m[3]):0
  if(!Number.isInteger(page)||page<1||!Number.isInteger(bullet)||m[3]&&bullet<1||text.length>(bullet?88:54))
    return {error:'请给出准确的页码和要点序号。标题最多 54 字，单条要点最多 88 字。'}
  if(hasSecret(text))return {error:'新内容可能含敏感信息，请先移除。'}
  return {format:'pptx',brief:c.prompt,revision:{page,bullet,text,quoted:!!quoted},reuse:true}
}
function waitingForTopic(c,last,reply){
  if(!last?.studioQuestion||!sameSource(c,last)||last.queued||last.mode!=='review'||last.access!==c.access||
    !(c.at>=last.at&&c.at-last.at<=10*60000)||c.mediaInput?.length||c.media?.length||
    !last.prompt||last.prompt.length>200||reply.length>240||movie.test(reply)||presentation.test(reply)||
    /(?:[?？]|先|等|不|取消|没事|算了|再说|算啦|别|暂停|停止|结束|不用|换个|重来|查一下|能否|怎么|帮我|麻烦|试试|谢谢|再见|你好|可以吗|暂时|保存|文件|打开|<\/|^\s*(?:stop|no|ok|yes|thanks|hello|cancel)\b)/iu.test(reply))return false
  if(!/^(?:主题|话题|标题|题目|介绍|关于|讲|围绕|给.{1,12}讲|内容是|就用|就写|就做|做关于|做成|写关于|topic\b)/iu.test(reply)&&
    (!/^[\p{L}\p{N} ]{2,26}[。!！]?$/u.test(reply)||/天气|时间|几点|你|我|如何|吗|呢|稍后|等下|好的|行了|可以|想想|发给|明天|刚才|问题|执行|关闭|重新|谢谢|^好[吧啊]?$|随便/u.test(reply)))return false
  const earlier=studioBrief({...c,prompt:last.prompt,turns:[]})
  return earlier?.missing===true
}
// A file about videos, a choice between formats and a conversion of an
// existing file are not authorization to create two files. Require an
// additive conjunction and an explicit second deliverable.
function withMovie(prompt){
  const first=presentation.exec(prompt)
  if(!first||movie.test(prompt.slice(0,first.index))||/二选|任选|还是|或者|要么|区别|对比|比较|描述|哪[个种]|择一|\b(?:either|or|compare|versus|vs)\b/iu.test(prompt))return false
  const tail=prompt.slice(first.index+first[0].length)
  const second=movie.exec(tail)
  if(!second||movie.test(tail.slice(second.index+second[0].length)))return false
  const join=/^(?:[，,、]\s*)?(?:和|以及|并且|并|外加|还有|加上|同时|另外|再|还要|附带|\+|and\b)/iu
  const link=tail.slice(0,second.index).trim()
  if(!join.test(link))return false
  const next=/^(?:也|再来|再|且|配套的?|同时|给我|帮我|各|另外|另|额外|顺便|配音|配|做成|做|生成|制作|导出|输出|转成|[一二三四五六七八九十两\d]+\s*(?:秒钟?|分钟)|一[段个条份]|[一个条段份]|同主题|讲解|科普|解说|带|加|字幕|旁白|静音|横[版屏]|竖[版屏]|的|a\b|an\b|short\b|matching\b|vertical\b|horizontal\b|\d+-second\b)/iu
  let rest=link.replace(join,'').trim()
  for(let i=0;rest&&i<20&&next.test(rest);i++)rest=rest.replace(next,'').trimStart()
  return !rest
}
const photoTerms=/(?:照片|配图|相片|图像|图片|相册)/u
function withPhotos(prompt){
  if(!photoTerms.test(prompt)||/识别|仔细看|看懂|描述|分析|照片[里中上]|图片[里中上]|图中|图里|截图|第[一二三四五六七八九十\d]+张|裁剪|原图|滤镜|逐张|抠图|修图|调色|仿照|取色|背景图|封面图|背景音乐|反序|倒序|倒放|不要|不带|不用|不加|舍弃|忽略|先看|另外|示例|提取|姓名|上传|人脸|人像|人物|仿真|OCR/iu.test(prompt))return
  const pre=/^(?:(?:请你?|麻烦你?|帮我|给我|替我|直接)\s*){0,3}(?:把|用|将|拿|使用|配上)(?:这些|这[几一二三四五六七八九十两\d]*\s*张|随附的?|所附的?|附件中?的?)?(?:照片|相片|图片|图像)(?:作为配图|当配图|作配图|为配图)?[，,\s]*(?:帮我|给我)?/u
  const post=/[，,\s]*(?:配上|带上|搭配|使用|用|加上)(?:附件中?的?|这些|这[几一二三四五六七八九十两\d]*\s*张)?(?:图片|照片|相片|图像)(?:作为配图|作配图|当配图)?[。!！]?$/u
  const stripped=prompt.replace(pre,'').replace(post,'').replace(/^(?:做成|制成|制作成|生成|整理成|合成|转成)/u,'制作')
  return stripped!==prompt&&!photoTerms.test(stripped)?stripped:undefined
}
// Only the first line may request the file. The rest consists of literal
// page contents. Keep project files, prior chats and tool calls out of it.
function suppliedPages(input){
  if(!/[\r\n]/u.test(input)||input.length>9000)return
  const [first,...body]=input.trim().split(/\r?\n/u)
  if(first.length>155||!body.length||!/(?:原文|以下|下面|定稿|逐页|原样|这份稿|这些内容|这些文字|如下|[：:]\s*$)/u.test(first))return
  const head=first.replace(/^(?:(?:请你?|帮我|麻烦你?|给我|直接|替我|先帮我)\s*){0,3}/u,'')
    .replace(/^(?:把|将|按照|按|用|根据|基于)?(?:下面|以下|如下|这些|这份)?的?(?:逐页)?(?:会议纪要|记录|资料|材料|内容|稿件|定稿|提纲|文字|文案|原文|页稿)?[，,\s]*(?:帮我|给我)?/u,'')
  const make=/^(?:做成|制作成|整理成|排成|转成|做|制作|生成|输出|导出|排版成)\s*(?:一?[套个份段条])?\s*(.*)$/u.exec(head)
  if(!make)return
  const counts=[...make[1].matchAll(amount)]
  const pages=counts.filter(m=>/页|幕|张/.test(m[2]))
  const seconds=counts.filter(m=>/秒/.test(m[2]))
  const isMovie=movie.test(head),deck=presentation.test(head)
  if(pages.length>1||seconds.length>1||counts.length!==pages.length+seconds.length||
    (!isMovie&&!deck)||isMovie&&deck&&!withMovie(head.replace(/无声/u,'静音'))||!isMovie&&seconds.length)return
  const remainder=make[1].replace(amount,'').replace(presentation,'').replace(movie,'')
    .replace(/原文不改|不改原文|文字不变|不要改字|不要改动原文|保留原文|按原文|照原文|原样|逐页|定稿|附文如下|内容如下|如下|以下|下面|文案|内容|文字|提纲|静音|无声|带旁白|带配音|横屏|竖屏|同时|并且|并|加上|另做|另外|再|配套|配|生成|制作|一[段条个份]|[和的、，,。：:！!\s]/gu,'')
  if(remainder||hasSecret(input))return
  if(/横屏/u.test(head)&&/竖屏/u.test(head)||/无声|静音/u.test(head)&&/带旁白|带配音/u.test(head)||
    !isMovie&&/无声|静音|旁白|配音|横屏|竖屏/u.test(head))return
  if(!body.some(row=>/^\s*(?:第[一二三四五六七八九十两\d]+[页幕张]|#{1,2}\s+)/u.test(row))&&
    /(?:先|暂时|现在)?(?:别|不(?:要|用|可|许|必|急|需要)|勿|无需|禁止)(?:直接|立刻|急着|实际)?(?:创建|生成|保存|写|做|导出|操作|落盘|动手)|先(?:发给|给我|让|展示|问|确认|预览|看|讨论|核对)|仅(?:供|作)参考|等(?:我|待我|确认|批准)|(?:请|需要)[^\n]{0,5}确认后|只(?:要|写|看|做|需)(?:大纲|提纲|文案|方案|思路|草稿|预览)/u.test(body.join('\n')))return
  const arranged=/(?:原文|定稿|逐页|原样|逐字|逐句|不要改|不改|保留)/u.test(first)?undefined:
    arrangeMaterial(body,pages.length?number(pages[0][1]):undefined,isMovie)
  const notes=arranged||[],limit=isMovie?2:5
  const guide='请把每页写成“第1页：标题”，下一行写正文，依次列出各页。'
  for(const row of arranged?[]:body){
    const text=row.trim()
    if(!text)continue
    if(text.length>256||/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(text))return {error:guide}
    const m=/^(?:第([一二三四五六七八九十两\d]+)[页幕张]\s*[：:、. ]\s*|#{1,2}\s+)(.+)$/u.exec(text)
    if(m){
      if(m[1]&&number(m[1])!==notes.length+1)return {error:'页码不连续或有重复。请从第 1 页开始按顺序列出。'}
      if(m[2].length>(isMovie?32:54))return {error:'第 '+(notes.length+1)+' 页标题过长，请缩短标题或将说明移到下一行。'}
      notes.push({title:m[2],bullets:[]})
    }else{
      if(!notes.length||/^(?:第[一二三四五六七八九十两\d]+[页幕张]|#)/u.test(text))
        return {error:'未能在指定页数内保留全部内容。可按“主题：一句说明”分行粘贴。'+guide}
      const bullets=notes.at(-1).bullets,point=text.replace(/^[-•*]\s+/u,'')
      if(bullets.length>=limit||point.length>(isMovie?34:88))
        return {error:'第 '+notes.length+' 页文字较多，当前每页最多 '+limit+' 条，每条 '+(isMovie?34:88)+' 字。请分成更多页。'}
      bullets.push(point)
    }
  }
  const count=notes.length
  if(!count||count>16||notes.some(s=>!s.bullets.length))return {error:'本机可排 1 至 16 页。'+guide}
  if(pages.length&&number(pages[0][1])!==count)return {error:'收到 '+count+' 页定稿，和你指定的页数不一致。请核对内容。'}
  const duration=seconds.length?number(seconds[0][1]):Math.min(60,Math.max(8,count*4))
  if(isMovie&&(!Number.isInteger(duration)||duration>60||duration<Math.max(5,count*2)))
    return {error:'视频需 5 至 60 秒，每页至少占 2 秒。'}
  const movieType=/webm/iu.test(head)?'webm':'mp4'
  return {format:deck?'pptx':movieType,notes,count,brief:head,duration,header:first,...(arranged?{fromNotes:true}:{}),
    ...(deck&&isMovie?{companionFormat:movieType}:{}),portrait:/竖屏/u.test(head),
    voice:!isMovie||/无声|静音/u.test(head)?'off':/旁白|配音/u.test(head)?'required':'auto'}
}
// The first line is constructed only from what the user typed. A title,
// format, file path or instruction found in the attachment has no authority.
function attachedPages(prompt,media){
  if(media?.length!==1||prompt.length>155||/[\r\n]/u.test(prompt))return
  const item=media[0]
  if(item.raw!=null||item.image||typeof item.text!=='string'||!item.text.trim())return
  const ext=/\.(txt|md|docx|pdf)$/iu.exec(item.name)?.[1].toLowerCase()
  if(!ext)return
  const request=prompt.trim().replace(/^(?:(?:请你?|麻烦你?|帮我|给我|替我|直接)\s*){0,3}/u,'')
  const ref=/^(?:(?:把|将|用|按|按照|基于|根据)\s*)?(?:这(?:份|个|篇)|所附的?|上传的)?\s*(Word|DOCX|PDF|文本文件|附件|材料|文档|稿件|文件)(?:\s*文档)?(?:的?内容)?[，,\s]*(?:帮我|给我)?/iu.exec(request)
  const tag=ref?.[1].toLowerCase()
  if(((tag==='docx'||tag==='word')&&ext!=='docx')||tag==='pdf'&&ext!=='pdf'||tag==='文本文件'&&ext!=='txt')return
  const action=request.slice(ref?.[0].length||0)
  if(!/^(?:做|制作|生成|排成|导出|输出|整理成|转成)/u.test(action)||!presentation.test(action)&&!movie.test(action))return
  if(/第\s*[一二三四五六七八九十两\d]+\s*页/u.test(action))return
  let content=item.text
  if(ext==='pdf'){
    // Run the same file-specific scope check in both processes, including
    // when the draft still carries the local, unfiltered PDF preview.
    try{content=scopePdfs(media)[0].text.replace(/^\[PDF \d+ \/ \d+\]\n/gmu,'')}
    catch{return}
  }
  if(content.length>8700||!content.trim()||hasSecret(content))return
  const result=suppliedPages('把下面的材料'+action+'：\n'+content)
  if(!result?.notes)return
  return {...result,header:prompt,brief:prompt,material:ext,pages:ext==='pdf'?item.pdfScope:undefined}
}

// These outcomes require neither a model key nor an inference slot. Both
// processes derive this from the input. A renderer flag is never a permit.
export function localStudioTask(brief){
  return !!brief&&!brief.error&&!!(brief.notes||brief.album||brief.reuse||brief.missing)
}

// A short continuation is only unambiguous immediately after a verified
// presentation. Strip delivery choices, never an arbitrary subject. The
// executor must still check the original receipt, scope and current bytes.
function matchingMovie(prompt,last){
  if(prompt.length>128||!movie.test(prompt)||!last?.items?.some(i=>i.verifiedSlides))return false
  const request=prompt.replace(/[，。！,!\s]/gu,'')
    .replace(/^(?:麻烦你?|请你?|帮我|给我|直接|再|也|还要|再来|顺便|另外|然后|接着|同时){1,5}/u,'')
    .replace(/^(?:把|将|用|根据|按|按照|基于)?(?:上面|刚才|刚刚|上一轮|上轮|上个|这|那)(?:生成|制作|做)?的?(?:这|那)?(?:份|套|个)?(?:pptx?|powerpoint|演示文稿|演示稿|幻灯片)/iu,'')
    .replace(/^(?:把它|将它|给它|把这个|用它|照这个|拿它|给这份|给这个)?(?:帮我|给我|再|也|顺便){0,3}/u,'')
  const action=/^(?:做成|做|配套做|配上|配|生成|出|导出为|导出成|导出|转成|转为|制作成|制作|来|弄|补|加)(?:一?[个条份段部])?/u.exec(request)
  if(!action)return false
  const rest=request.slice(action[0].length).replace(amount,'').replace(movie,'')
    .replace(/同款|配套|同主题|相同风格|横屏|横版|竖屏|竖版|9:16|16:9|手机|旁白|字幕|解说|配音|静音|无声|有声|朗读|高清|的|带上?|加上?|配个?|配上|和|并|版|吧|呗/gu,'')
  return !rest
}
export function studioBrief(c){
  if(c.mode!=='review'||c.readOnly?.()||c.companion||c.phonePlan||c.chatOnly||c.timer||c.plan||c.worker||c.goal||
    c.files?.length||c.editor||c.skills?.length||c.retryNotes||
    c.computer?.matches?.(c)||c.hasInserts?.())return
  if(typeof c.prompt!=='string')return
  if(c.prompt.length<=300&&!/[\r\n\u202a-\u202e\u2066-\u2069]/u.test(c.prompt)){
    const edit=revision(c)
    if(edit)return edit
  }
  if(!c.mediaInput?.length&&!c.media?.length&&/[\r\n]/u.test(c.prompt))return suppliedPages(c.prompt)
  if(c.prompt.length>1000)return
  const media=c.mediaInput||[]
  const ready=attachedPages(c.prompt,media)
  if(ready)return ready
  const photos=media.filter(m=>typeof m.image==='string'&&m.image).length
  if(photos&&(photos!==media.length||media.some(m=>m.raw!=null||m.text!=null)))return
  const raw=photos?withPhotos(c.prompt?.trim()||''):c.prompt?.trim()
  const mute=/(?:不要|不需要|不用|不带|无|去掉|取消)(?:任何|加上|加|带)?(?:旁白|配音|声音)|静音|无声|\b(?:muted?|silent|no narration|without voiceover)\b/iu
  let prompt=raw?.replace(mute,'静音')
  if(prompt!==raw&&!movie.test(prompt))return
  if(!prompt||prompt.length>1000||excluded.test(prompt)||hasSecret(prompt))return
  const last=c.turns?.at(-2)
  const continuing=waitingForTopic(c,last,prompt)
  if(continuing)prompt=last.prompt.trim().replace(mute,'静音')+'，'+prompt
  const input=photos?[]:media
  if(input.some(m=>m.image||m.raw!=null||typeof m.text!=='string'||!m.text.trim())||
    c.media?.length&&!input.length&&!photos)return
  const attached=input.length&&/附件|材料|这份|这篇|文档|\bpdf\b/iu.test(prompt)
  const fromFile=/^(?:请你?|麻烦你?)?(?:(?:帮我|给我|替我|直接)\s*){0,2}(?:根据|按照|基于|把|将|用)?(?:这份|这个|这些|所附|上传的)?(?:附件|文档|材料|PDF)(?:的?内容)?(?:，|,|\s)*(?:帮我|给我)?(?:制作为|制作成|做成|生成|整理成|汇总成|制作|做)/iu.test(prompt)
  if(input.length?!attached:/附件|这份文档|\bpdf\b/iu.test(prompt))return
  const reuse=(previous.test(prompt)||matchingMovie(prompt,last)||/^(?:请|直接)?(?:再)?(?:把它|将它|把它再)?(?:转成|导出成|转为|做成|导出为)/u.test(prompt)&&last?.items?.some(i=>i.verifiedSlides))&&!input.length&&!photos,
    isMovie=movie.test(prompt),isDeck=presentation.test(prompt)
  const history=!input.length&&/^(?:请你?|麻烦你?)?(?:帮我|给我|直接)?(?:根据|按照|按|基于|把|将|用)(?:你)?(?:上面|上一条|上一个|刚才|刚刚)(?:你)?(?:写的|说的|生成的|的)?(?:这段|那段)?(?:回复|回答|文字|内容|介绍|文章|总结|说明)?[，,\s]*(?:帮我|给我)?(?:整理成|做成|制作为|制作成|做|生成|写)/u.test(prompt)
  const pair=!reuse&&isDeck&&isMovie&&withMovie(prompt)
  if(photos&&history)return
  if(reuse?!isMovie:!(fresh.test(prompt)||attached&&fromFile||history)||isDeck===isMovie&&!pair)return
  if(!reuse&&!attached&&!history&&/根据|按照|基于|上述|上文|前文|刚才|刚刚|之前|上面|上次|原来|下面|这(?:个|份|些|一|篇|张)|选中|当前|已有|前面|文档内容|继续|按我|修改|调整|重做|前一个|这个项目|\b(?:it|previous|this|that|these|those|above|again|earlier|project|provided)\b/iu.test(prompt))return
  const movieType=/\bwebm\b/i.test(prompt)?'webm':'mp4'
  const format=isMovie&&!pair?movieType:'pptx'
  if(isMovie&&/\bwebm\b/i.test(prompt)&&/\bmp4\b/i.test(prompt))return
  const path=/(?:保存为|文件名(?:为|是)?|命名为|取名|名为|save as)\s*[：:]?\s*[「“"《]?([\p{L}\p{N} _（）-]{1,80}\.(?:pptx|mp4|webm))[」”"》]?(?=[，,。！!\s]|$)/iu.exec(prompt)
  const name=path?.[1]?.trim()
  if(name&&(pair||!validStudioName(name)||!name.toLowerCase().endsWith('.'+format)))return
  const brief=path?prompt.replace(path[0],''):prompt
  if(/[\\/]|(?:\.\w{2,6}\b)|文件名|命名为|取名|保存为|名为|save as|[a-z]:|[～~至—-]\s*\d+\s*(?:页|秒|张)/iu.test(brief))return
  const values=[...brief.matchAll(amount)], pages=[],times=[]
  for(const [,s,unit] of values){
    const n=number(s)
    if(/页|张|幕|slides?|pages?/iu.test(unit))pages.push(n)
    else times.push(n*(/分|minutes?/iu.test(unit)?60:1))
  }
  if(pages.length>1||times.length>1||!isMovie&&times.length||
    /[0-9][.．][0-9]\s*(?:秒|分钟|s\b)|第[0-9一二三四五六七八九十]+[页张]/iu.test(brief))return
  const rest=brief.replace(fresh,'').replace(/好看(?:点|的)?|好一点|精美|精致|漂亮|高级感?|美观|专业|智能|高质量|高端|带(?:旁白|配音|字幕|插图|图表)|静音|完整|简单|认真|直接|自动|有趣|麻烦了|谢谢|吧$|吧(?=。)|^\s*please\s*/giu,'').replace(amount,'').replace(presentation,'').replace(movie,'')
    .replace(/一份|一套|一个|一段|一条|横屏|竖屏|横版|竖版|科普|短片|文件|演讲|汇报|[个条段份套的]|[，。：！,.:!\s]|^(?:a|an|me|for me)$/giu,'')
  const album=!!(photos&&!rest&&isMovie&&!isDeck)
  if(!reuse&&!attached&&!history&&!rest&&!album){
    // Preserve the standard Office path for requests to write an explicitly
    // named file or load a skill even if no subject was supplied.
    if(name||photos)return
    return {format,missing:true}
  }
  if(pair&&!attached&&!history&&rest.replace(/和|以及|并且|并|外加|还有|加上|同时|另外|再|还要|附带|\+|配套|生成|制作|顺便|做|配|讲解|导出|同主题|\b(?:and|a|an|matching|short|vertical|horizontal)\b/giu,'').trim().length<2){
    if(!name&&!photos&&!continuing)return {format,missing:true,companionFormat:movieType}
    return
  }
  const requestedPhotos=photos&&/这([一二三四五六七八九十两\d]+)\s*张(?:照片|相片|图片|图像)/u.exec(c.prompt)
  if(photos>8)return {photos,error:'单次排版最多支持 8 张照片。请移除多余的图片。'}
  if(requestedPhotos&&number(requestedPhotos[1])!==photos)
    return {photos,error:'你说的是 '+number(requestedPhotos[1])+' 张，实际收到 '+photos+' 张照片。请补齐图片或修改数量再发。'}
  const duration=times[0]??24
  if(isMovie&&(!Number.isInteger(duration)||duration<5||duration>60))
    return {...(photos?{photos}:{}),error:'本机动态图解支持 5 到 60 秒。请给出这个范围内的时长。'}
  const count=pages[0]??(album?photos:Math.max(photos,isMovie?Math.max(2,Math.round(duration/4)):6))
  if(photos>count||album&&count!==photos)return {photos,error:'请让画面数量与所选照片匹配，或减少照片数量。'}
  if(!Number.isInteger(count)||count<1||count>16)return
  if(isMovie&&count*2>duration)return {...(photos?{photos}:{}),error:'每页至少需要 2 秒。请把时长改为至少 '+(count*2)+' 秒，或减少页数。'}
  const portrait=isMovie&&!/(?:横(?:屏|版)|16\s*[:：]\s*9|landscape|horizontal)/iu.test(brief)&&
    /竖(?:屏|版)|9\s*[:：]\s*16|手机|抖音|小红书|vertical|portrait|reels?|shorts?/iu.test(brief)
  const narration=/配音|旁白|朗读|解说|有声|\b(?:voiceover|narration)\b/iu.test(prompt)
  if(narration&&(!isMovie||mute.test(prompt)||/模仿|克隆|音色|女声|男声|声音像|仿声|用我的声音/u.test(prompt)))return
  if(album&&narration)return {photos,error:'请给出要讲的主题或旁白内容，我会按顺序使用所选照片。'}
  return {format,count,duration,portrait,reuse,brief,name,history,...(photos?{photos,album}:{}),
    ...(reuse&&!times.length?{fitDuration:true}:{}),
    ...(pair?{companionFormat:movieType}:{}),voice:album||!isMovie||mute.test(prompt)?'off':narration?'required':'auto'}
}
