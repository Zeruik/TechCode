import {unconfirmedTool} from './run-projection.mjs'
// First-party response guidance. No tools, authority or inspection of
// previous chats. Never use model prose to label an execution successful.
export const expressionName='techcode-plain-language'
export const styles={brief:'简洁协作',handoff:'工程交接',formal:'正式说明'}
const kind=value=>typeof value==='string'&&Object.hasOwn(styles,value)
export function atStart(prefs,chat){
  if(prefs.plainLanguage===false)return null
  const style=!chat.standalone&&prefs.replyStyles?.[chat.project]
  return kind(style)?style:'brief'
}
export function expressionChange(prefs,a){
  if(Object.hasOwn(a,'enabled')){
    if(typeof a.enabled!=='boolean'||a.style!==undefined||a.project!==undefined)throw Error('请选择表达方式。')
    return {plainLanguage:a.enabled}
  }
  if(!kind(a.style)||typeof a.project!=='string'||!prefs.projects.includes(a.project))throw Error('请选择表达方式。')
  const replyStyles={...prefs.replyStyles}
  if(a.style==='brief')delete replyStyles[a.project]
  else replyStyles[a.project]=a.style
  return {replyStyles}
}
export const reservedExpression=value=>typeof value==='string'&&
  value.normalize('NFKC').trim().toLowerCase().replace(/[\s_]+/g,'-')===expressionName
const pendingReadback={
  test(ask){
    const action=/写入|写完|写了|副本|另存|提交|发出|点击|\b(?:write|wrote|save[ds]?|copy|submit\w*|sen[td]|click\w*)\b/i
    if(!action.test(ask))return false
    return /断线|断开|掉线|回读.{0,5}(?:在路上|未到|没到|等待|失败|中断|超时|待确认)|(?:未收到|没收到|等待)(?:回执|回读)|没读到/.test(ask)
      || /(?:no|missing|pending|waiting for) readback|readback (?:is )?(?:pending|missing|failed|timed out)/i.test(ask)
      || /disconnect|connection (?:was )?(?:lost|dropped)|before verification|unconfirmed/i.test(ask)
  }
}
const channels=[
  [/纠正|说错|不对吧|incorrect|you were wrong|correction/i,'指出错处和依据，别顺着错误假设说。','Name the error and the evidence, even if you disagree.'],
  [/发给|给客户|给老师|公告|公开信|草拟|邮件|client|e-?mail|public statement|letter to/i,'只写给收件人的成稿。保留原有称谓，别把第三人改成收件人。','Return the edited text alone. Add no commitments.'],
  // Only add this reminder when the user describes both an effect and a
  // missing observation. It cannot grant a tool or change the run status.
  [pendingReadback,
    '回读中断时结果未确认。恢复连接后先只读核对目标，核实前别重复操作。','Missing readback leaves the result unknown. Reconnect for a read-only check before any retry.'],
  [/进度|现在怎样|好[了没]|做完没|怎么样了|到哪|status update|progress|done yet/i,'说清还有哪一步没确认。','Describe what needs checking.'],
  [/故障|异常|报错|报警|怎么失败|error|failed|incident/i,'先说错误和影响，给一步排查建议，不猜原因。','Give one diagnostic step without guessing.'],
  [/一步一步|新手|教我|入门|tutorial|step by step|beginner/i,'操作步骤用界面原词，不扩写按钮名。','Use the exact labels for each step.']
]
const project={
  handoff:['交接时写清依据、风险和接手动作。','Hand off evidence, risks and next actions.'],
  formal:['使用正式、克制的说明语气。','Use measured, formal language.']
}
const compiled=typeof TECHCODE_EXPRESSION==='undefined'?null:TECHCODE_EXPRESSION
export function responseGuidance(c,rules=compiled){
  if(!rules||!kind(c.deliveryStyle)||c.timer||c.worker||c.textTeam||c.goal?.verifyOnly||c.xiumiDraft||
    c.chatSearch||c.wordRequest||c.computer?.link?.windows?.length||typeof c.prompt!=='string')return ''
  const ask=c.prompt.slice(0,900)
  if(/(?:只|仅|原样|照抄|逐字)(?:需|要|能)?(?:输出|回复|返回|回答|复述|抄写)|(?:json|xml|csv)\b|verbatim|reply only|exactly|only output|return only/i.test(ask))return ''
  const lang=/[\u3400-\u9fff]/.test(ask)?0:1
  const hint=channels.find(([re])=>re.test(ask))?.[lang+1]
  return '\n'+[rules[lang],hint,project[c.deliveryStyle]?.[lang]].filter(Boolean).join(lang?' ':'')
}

// One tracker per loop. Only consume executor metadata from this run.
// Repeated observations of a completed call are not new work.
export function feedback(){
  const seen=new Set()
  return function next(items,en=false){
    if(!Array.isArray(items))return ''
    let ok=0,failed=0,denied=0,unknown=0
    for(const i of items){
      if(i.kind!=='tool'||!i.done||!i.id||seen.has(i.id))continue
      seen.add(i.id)
      if(i.denied)denied++
      else if(unconfirmedTool(i))unknown++
      else if(i.failed)failed++
      else ok++
    }
    const caution=unknown?(en?'\nDesktop actions with unconfirmed results: '+unknown+'. Check the target before proceeding. Do not repeat.':
      '\n电脑操作结果未确认 '+unknown+' 次。先核对目标状态，不得直接重做。'):''
    if(!ok&&!failed&&!denied)return caution
    return caution+(en?'\nNew tool receipts (success / failure / denied): '+[ok,failed,denied].join('/')+'.':
      '\n新增工具回执（成功／失败／拒绝） '+[ok,failed,denied].join('/')+'。')
  }
}
