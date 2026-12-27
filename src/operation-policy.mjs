import {studioBrief,validStudioName} from './studio-brief.mjs'

// Host decisions for short-lived desktop tasks. The model chooses the next
// tool and target, never the scope of the grant. Re-evaluate at dispatch.
const sensitive=/同意|签署|允许|授权|批准|启用权限|确定|确认|继续安装|保存|写入|另存|覆盖|替换|关闭|退出|注销|登录|注册|信任|同步|分享|发送|转发|提交|发布|下单|上传|下载|付款|支付|扣款|绑定|连接账户|验证码|密码|密钥|购买|转账|复制|剪切|粘贴|拷贝|重置|恢复出厂|删除|移除|丢弃|清空|格式化|清除历史|销毁|安装|卸载|更新软件|运行|执行|重启|关机|禁用|订阅|打开链接|验证|发帖|调用|copy|paste|pay|send|delete|install|confirm|allow|submit|password|purchase|sign[ -]?in|\b(?:ok|yes|accept|agree|grant|run|execute|reset|enable|trust|approve|open link|remove|install|uninstall|upload|download|share|save|bind|sync|publish|order|transfer|logout|login|wipe|subscribe|overwrite|update|restart|discard|exit|close|cut|erase|clear|replace|signature|log in)\b/iu
export const sensitiveControl=name=>sensitive.test(String(name||'').normalize('NFKC').replace(/\p{Cf}/gu,'').replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu,''))
const passive=new Set(['inspect','focus','move','wheel'])
const navigation=new Set([9,33,34,35,36,37,38,39,40])
const simple=/^(?:上一步|上一个|上页|上一页|下一页|下页|下一个|展开|收起|缩小|放大|首页|预览|查看|目录|详情|切换视图|返回|后退|前进|搜索|previous|back|next page|previous page|expand|collapse|zoom in|zoom out|preview|view|history|find|[0-9])$/iu
const valid=c=>!c.worker&&!c.timer&&!c.plan&&!c.companion&&!c.phonePlan&&!c.readOnly?.()&&c.mode==='review'
export function needsScreenReview(d,cmd,row){
  if(!d.auto||cmd.op==='shortcut'&&[67,83].includes(cmd.code))return true
  // A directly connected checkbox is a local option, not a "sync now"
  // button. Never apply this exception to an automatically discovered app.
  return !!row&&sensitiveControl(row.name)&&!(
    !d.all&&!d.named&&row.role==='checkbox'&&/^(?:同步|sync)$/iu.test(row.name))
}
export function screenDecision(c,d,cmd,row){
  if(!valid(c))return 'deny'
  if(d.all&&c.liveAccess&&!c.liveAccess(d.scope.access))return 'deny'
  if(cmd.op==='indicate')return d.guide?'allow':'deny'
  if(d.guide&&cmd.op!=='inspect')return 'deny'
  if(needsScreenReview(d,cmd,row))return 'confirm'
  if(d.named){
    if(!(c.allowFull?.()||c.allowNamed?.()||d.all&&c.liveAccess?.(d.scope.access)))return 'deny'
    return ['inspect','activate','focus'].includes(cmd.op)?'allow':'deny'
  }
  if(c.allowFull?.())return 'allow'
  if(!d.all||!c.liveAccess?.(d.scope.access))return 'confirm'
  // One click grants inspection of a particular candidate. A cloud screenshot
  // and unrestricted coordinates are separate from semantic local navigation.
  if(passive.has(cmd.op)||cmd.op==='see'&&c.provider==='local')return 'allow'
  if(cmd.op==='key'&&navigation.has(cmd.code))return 'allow'
  if(cmd.op==='shortcut'&&[70,9].includes(cmd.code))return 'allow'
  if(cmd.op==='type'&&d.edit&&d.instruction?.includes(cmd.text))return 'allow'
  if(cmd.op==='activate'&&row&&!d.partial&&['button','tab','radio','checkbox','menuitem'].includes(row.role)&&
     (simple.test(row.name)||d.instruction?.includes(row.name))&&[...d.controls.values()].filter(r=>r.name===row.name).length===1)return 'allow'
  if(['maximize','restore','moveWindow','resizeWindow'].includes(cmd.op)&&
    /最大化|移动窗口|还原窗口|调整窗口|缩放窗口|\b(?:maximize|restore|resize|move window)\b/iu.test(d.instruction||''))return 'allow'
  return 'confirm'
}

// An explicit URL identifies one navigation, not the rest of a site. Page
// content, model-supplied URLs and redirected pages cannot extend that grant.
export function publicReadDecision(c,{op,url,ordinary,owner,personal,manual}){
  if(!ordinary||!owner||personal||manual||!valid(c)||!['new','open','read','scroll'].includes(op))return false
  if(!c.liveAccess?.('auto')&&!c.liveAccess?.('assist'))return false
  try{
    const u=new URL(url)
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash)return false
    const host=u.hostname.replace(/\.$/,'')
    if(!host.includes('.')||/[^a-z0-9.-]|(^|\.)(?:local|lan|internal|localhost|test|home\.arpa)$|^\d+\.\d+\.\d+\.\d+$/iu.test(host))return false
    const specified=String(c.prompt||'').match(/https:\/\/[^\s<>"`，。；、！？（）【】]+/giu)||[]
    return specified.some(s=>{try{return new URL(s).href===u.href}catch{return false}})
  }catch{return false}
}


const formats=[
  ['docx',/(?:\b(?:Word|docx)\b|Word文档|\.docx\b)/iu],
  ['xlsx',/(?:\b(?:Excel|xlsx)\b|Excel表格|电子表格|\.xlsx\b)/iu],
  ['pptx',/(?:\b(?:PPTX?|PowerPoint)\b|幻灯片|演示文稿|\.pptx\b)/iu]
]
// The permit belongs to the host request. Do not infer a request to create
// another output from a tool call, a prior reply, or a filename in a document.
export function newStudioGrant(c,name,issued=false){
  if(!valid(c)||!validStudioName(name))return
  const task=studioBrief(c)
  if(!task||task.missing||task.error||task.name&&task.name!==name||
    ![task.format,task.companionFormat].some(ext=>ext&&name.toLowerCase().endsWith('.'+ext)))return
  if(c.allowFull?.())return 'full'
  // A slide may contain a question or a quote. It cannot change the first
  // line's request to create the file or the desktop user's write policy.
  const instruction=task.notes?task.header.replace(/原文不改|不改原文|文字不变|不要改动原文|不要改字/gu,''):
    task.revision?.quoted?c.prompt.replace(task.revision.text,''):c.prompt
  if(/先问|不|别|暂缓|批准|确认|只看|先看|审核|预览|草稿|等一下|[?？]|before|ask me|preview|confirm|wait/iu.test(instruction))return
  if(c.liveAccess?.('auto')&&c.allowWrite?.())return 'auto'
  if(c.liveAccess?.('assist')&&(issued||c.allowAssist?.()))return 'assist'
}
export function newOfficeGrant(c,name,issued=false){
  if(!valid(c)||!c.firstOfficeOutput||c.goal||c.hasInserts?.())return
  if(c.slideDesign)return newStudioGrant(c,name,issued)
  if(!/^[\p{L}\p{N}][\p{L}\p{N} _()（）-]{0,95}\.(?:docx|xlsx|pptx)$/iu.test(name)||
    /^(?:con|prn|aux|nul|com\d|lpt\d)\./iu.test(name))return
  const prompt=String(c.prompt||'').trim()
  if(prompt.length>1000||/[\r\n?？/\\]|先问|先给|不|别|仅|如果|假如|之后|审核|预览|等我|先看|先说|确认|批准|暂缓|覆盖|另存|合并|替换|原文件|发到|发给|上传|如何|讲解|怎么|示例|演示如何|教程|步骤|建议|提纲|大纲|草稿/u.test(prompt))return
  if(!/^(?:请\s*)?(?:(?:帮我|给我|直接|麻烦你)\s*){0,3}(?:制作|做|生成|创建|新建|导出|写|整理成|汇总成)/u.test(prompt))return
  const matched=formats.filter(([,re])=>re.test(prompt))
  if(matched.length!==1||!name.toLowerCase().endsWith('.'+matched[0][0]))return
  const refs=prompt.match(/\.(?:docx|xlsx|pptx)\b/giu)
  if(refs){
    const offset=prompt.indexOf(name)
    if(refs.length!==1||offset<0||offset&&/[a-z0-9_-]/iu.test(prompt[offset-1]))return
  }
  if(/文件名|命名|取名|保存为|名为|名字/u.test(prompt)&&!prompt.includes(name))return
  if(c.liveAccess?.('auto')&&c.allowWrite?.())return 'auto'
  if(c.liveAccess?.('assist')&&(issued||c.allowAssist?.()))return 'assist'
}
