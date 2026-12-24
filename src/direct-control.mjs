import {randomUUID} from 'node:crypto'
import {hasSecret,redact} from './providers.mjs'

// Only an explicit, single action in the user's message can take this path.
// Never parse the screen, a tool result, a transcript or an agent reply as a command.
export function parseControl(c){
  if(!c.computer?.matches(c)||c.computer.link?.windows?.length!==1||c.goal||c.skills?.length||
    c.worker||c.timer||c.plan||c.mode!=='review'||c.mediaInput?.length||c.files?.length||c.retryNotes)return
  const match=/^(?:请)?(指一下|标出|点击|勾选|取消勾选|show|click|check|uncheck) *(?:「([^「」]{1,64})」|"([^"]{1,64})"|“([^“”]{1,64})”)[。.!！]?$/iu.exec(c.prompt.trim())
  if(!match)return
  const name=match[2]||match[3]||match[4]
  if(!name.trim()||hasSecret(name)||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(name))return
  const verb=match[1].toLowerCase()
  if(c.computer.link.guide)return {name,guide:true}
  if(/^(指一下|标出|show)$/.test(verb))return
  return {name,checked:/^(点击|click)$/.test(verb)?null:/^(勾选|check)$/.test(verb)}
}

export async function directControl(c,execute){
  const {name,checked,guide}=parseControl(c)
  const {emit,signal,computer}=c
  const tool='Computer'
  const invoke=async input=>{
    signal.throwIfAborted()
    if(c.hasInserts?.())throw Error('已收到新指令，本次快捷操作已停止。')
    const callId=randomUUID()
    let started=false
    const announce=summary=>{started=true;emit({type:'tool',callId,tool,summary:redact(summary)})}
    try{
      await execute({...c,desktopCallId:callId,announce,confirm:q=>c.ask({tool,callId,...q},signal),
        auto:(patch,assisted)=>emit({type:'automatic',callId,patch,assisted})},{name:tool,input})
      signal.throwIfAborted()
      emit({type:'toolResult',callId,failed:false,text:input.op==='inspect'?'已在本机查找控件。':input.op==='indicate'?'仅标出控件，未点击。':'已发送点击并重新读取窗口。'})
    }catch(e){
      if(started&&!signal.aborted)emit({type:'toolResult',callId,failed:true,text:redact(e.message)})
      throw e
    }
  }
  const finish=delta=>emit({type:'text',part:1,delta})
  const find=()=>{
    const d=computer.link
    if(!d?.controls||d.partial)return
    const matches=[...d.controls.values()].filter(r=>r.name===name)
    return matches.length===1?matches[0]:undefined
  }
  await invoke({op:'inspect'})
  const target=find()
  if(!target)throw Error('无法唯一定位该控件，可能有重名或列表不完整。未点击。')
  if(guide){
    if(!target.enabled||target.actionable===false)return finish('找到了「'+name+'」。请将目标窗口移到前台，确认控件可用后重试。未点击。')
    await invoke({op:'indicate',ref:target.ref})
    return finish('已标出「'+name+'」的位置。指引模式下由你点击。')
  }
  if(checked!==null){
    if(target.role!=='checkbox'||typeof target.checked!=='boolean')throw Error('无法确认复选框状态，未点击。')
    if(checked===target.checked)return finish('「'+name+'」已是目标状态，无需点击。')
  }
  if(!target.enabled||target.actionable===false)throw Error('目标不可用或不在前台，未点击。')
  await invoke({op:'activate',ref:target.ref})
  const after=find()
  if(after?.role==='checkbox'&&target.role==='checkbox'&&typeof after.checked==='boolean'){
    if(checked!==null&&checked!==after.checked)throw Error('已发送一次点击，复选框未变为目标状态，请核对。')
    return finish('已核对「'+name+'」'+(after.checked?'已勾选。':'未勾选。'))
  }
  if(checked!==null)throw Error('已发送一次点击，未能确认复选框状态，请核对。')
  return finish('已向「'+name+'」发送一次点击。请在目标应用中核对结果。')
}
