import {randomUUID} from 'node:crypto'
import {hasSecret,redact} from './providers.mjs'
import {namedButtons} from './window-request.mjs'
import {screenIntent} from './screen-intent.mjs'
import {unverified} from './control-lease.mjs'

// Only explicit, already bound user actions can take this path.
// Never parse the screen, a tool result, a transcript or an agent reply as a command.
export function parseControl(c){
  if(!c.computer?.matches(c)||c.goal||c.skills?.length||c.companion||c.phonePlan||
    c.worker||c.timer||c.plan||c.mode!=='review'||c.mediaInput?.length||c.files?.length||c.retryNotes)return
  const d=c.computer.link
  if(d?.named){
    const {prompt,request,buttons}=d.named
    if(!d.auto||d.guide||d.unknown||d.consumed?.size||d.named.receipts?.length||!request||
      prompt!==c.prompt||d.windows?.length!==buttons.length||!buttons.length)return
    // Verify both the verb and target against the host resolver. In particular
    // a state request must never turn into a toggle after a handoff.
    const intent=screenIntent(prompt),labels=namedButtons(intent)
    if(JSON.stringify(intent)!==JSON.stringify(request)||labels?.length!==buttons.length||
      buttons.some((b,i)=>b!==labels[i]||hasSecret(b)))return
    return {bound:d.named}
  }
  if(d?.windows?.length!==1)return
  const match=/^(?:请)?(指一下|标出|点击|勾选|取消勾选|show|click|check|uncheck) *(?:「([^「」]{1,64})」|"([^"]{1,64})"|“([^“”]{1,64})”)[。.!！]?$/iu.exec(c.prompt.trim())
  if(!match)return
  const name=match[2]||match[3]||match[4]
  if(!name.trim()||hasSecret(name)||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(name))return
  const verb=match[1].toLowerCase()
  if(c.computer.link.guide)return {name,guide:true}
  if(/^(指一下|标出|show)$/.test(verb))return
  return {name,checked:/^(点击|click)$/.test(verb)?null:/^(勾选|check)$/.test(verb)}
}

export function controlReceipt(bound){
  return bound.receipts.map(({target,slot,app,button,verified,checked,unchanged})=>
    (slot?'第 '+target+' 步 · 窗口 '+slot:'窗口 '+target)+' · '+redact(app)+'「'+redact(button)+'」'+(checked!==undefined?(checked?'已勾选':'未勾选')+(unchanged?'，原状态符合，无需点击。':'，已核对。'):verified?'已核对显示结果。':'已发送点击并重新读取控件。')).join('\n\n')
}

export async function directControl(c,execute,plan=parseControl(c)){
  const {name,checked,guide,bound}=plan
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
      emit({type:'toolResult',callId,failed:false,text:input.op==='inspect'?'已在本机查找控件。':input.op==='focus'?'已请求切换窗口，需重新定位。':input.op==='indicate'?'仅标出控件，未点击。':'已发送点击并重新读取窗口。'})
    }catch(e){
      if(started&&!signal.aborted)emit({type:'toolResult',callId,failed:true,text:redact(e.message)})
      throw e
    }
  }
  const finish=delta=>emit({type:'text',part:1,delta})
  const find=(label=name)=>{
    const d=computer.link
    if(!d?.controls||d.partial)return
    const matches=[...d.controls.values()].filter(r=>r.name===label)
    return matches.length===1?matches[0]:undefined
  }
  if(bound){
    const link=computer.link
    const proof=index=>{
      signal.throwIfAborted()
      if(link!==computer.link||link.named!==bound||!computer.matches(c))throw Error('窗口授权已结束。')
      if(link.unknown||link.consumed.size!==(bound.receipts?.length||0))throw Error(unverified)
      const record=bound.receipts?.[index]
      if(record&&(record.target!==index+1||record.slot!==link.nativeSlots?.[index]||record.button!==bound.buttons[index]||bound.receipts.length!==index+1))
        throw Error(unverified)
      return record
    }
    try{
      for(const [index,label] of bound.buttons.entries()){
        const window=index+1
        if(proof(index))throw Error(unverified)
        await invoke({op:'inspect',window})
        if(proof(index))continue // Already checked, verified on the host.
        let row=find(label)
        if(row?.enabled&&row.actionable===false){
          await invoke({op:'focus',window})
          await invoke({op:'inspect',window})
          if(proof(index))continue
          row=find(label)
        }
        if(!row||!row.enabled||row.actionable===false||link.window!==window)
          throw Error('窗口 '+window+' 没有唯一可用的「'+redact(label)+'」，请让控件可见并核对名称。')
        await invoke({op:'activate',window,ref:row.ref})
        if(!proof(index))throw Error(unverified)
      }
    }catch(e){
      signal.throwIfAborted()
      if(bound.receipts?.length)finish(controlReceipt(bound))
      throw Error('已收到 '+(bound.receipts?.length||0)+' / '+bound.buttons.length+' 个窗口操作回执。'+e.message)
    }
    return finish(controlReceipt(bound))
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
