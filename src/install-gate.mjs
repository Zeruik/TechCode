// Only reason codes cross the renderer boundary. No chat titles, paths,
// pending text, phone identifiers or window names belong in diagnostics.
const host={
  dirty:'代码编辑器有未保存的文件，请先保存。',
  jobs:'有运行中、排队或等待确认的任务，请在任务列表中处理或停止。',
  terminals:'终端仍在运行，请先结束终端会话。隐藏面板仍会保留会话。',
  control:'正在退出或启动安装程序，请稍候。',
  lock:'正在处理其他操作，请稍后重试。',
  review:'插件或技能仍在审核，请等审核结束。',
  audio:'正在录音、转写或合成语音，请先结束语音操作。',
  evolving:'正在整理技能，请等处理结束。',
  repairs:'快速修复或问题反馈仍在处理，请稍后重试。',
  account:'账号授权仍在进行，请先完成或取消授权。',
  naming:'正在生成标题，请稍后重试。',
  computer:'仍在共享电脑窗口或屏幕，请先停止共享。无需断开手机配对。',
  scheduling:'正在处理定时任务，请稍后重试。',
  volatileDraft:'手机接力有仅存在内存中的草稿，请在侧栏「草稿」中另存后处理。'
}
const surface={
  main:'尚未确认主窗口的保存状态，请等待加载完成再试。',
  quick:'请检查桌宠快捷对话中的草稿、发送状态或打开的菜单。',
  other:'其他对话或新对话仍有草稿、文件引用或已选技能，请切回检查。',
  draft:'当前输入框有未发送的文字，请先另存并处理草稿。',
  files:'当前对话仍有文件引用，请先处理或取消引用。',
  chosen:'当前对话仍有选中的技能或插件，请先处理。',
  attachment:'有未发送的附件，请检查当前及其他对话。',
  loading:'正在读取附件，请等读取完成。',
  sending:'正在发送消息，请等发送完成。',
  pending:'手机接力草稿正在同步，请稍后重试。',
  conflict:'两端草稿不同，请先在输入框上方核对并选择保留的版本。',
  error:'接力草稿未同步，请先另存并检查草稿长度和内容。',
  modal:'还有打开的菜单或对话框。',
  changed:'检查期间有新的输入或窗口变化，请核对草稿后重新尝试。',
  timeout:'窗口没有及时响应，无法确认草稿是否已保存，请稍后重试。'
}
export function composerBlocks({ready,other,dirty,draft,files,chosen,attachment,loading,sending}){
  return Object.entries({main:!ready,other,dirty,draft,files,chosen,attachment,loading,sending})
    .filter(([,value])=>value).map(([name])=>name)
}
export function installReasons(s,idle=false){
  const reasons=Object.keys(host).filter(key=>s[key])
  if(idle&&(s.tabs||s.soon||s.deferred||s.seconds<300||!s.enabled||!s.download||!s.idle))reasons.push('idle')
  return reasons
}
export const installBlocked=(s,idle=false)=>installReasons(s,idle).length>0
export function installMessage(reasons,restart=false){
  const labels={...host,...surface}
  return [restart?'更新已安装，暂未重启。':'暂时无法开始安装。',
    ...[...new Set(reasons)].map(key=>Object.hasOwn(labels,key)?labels[key]:surface.main)].join('\n')
}

// Check the live DraftLink independently of the parent render. In particular,
// clearing a draft starts an asynchronous write even though the box is empty.
const probe=idle=>`(() => {
  const {updateClear,updateReasons}=document.documentElement.dataset
  const issues=updateClear==='1'?[]:(updateReasons||'main').split(',')
  const mirror=document.querySelector('[data-draft-sync]')?.dataset
  const sync=mirror?.draftSync
  if(sync&&sync!=='saved')issues.push(sync)
  if(${idle===true}&&document.querySelector('.scrim:not(:has(.autoUpdateNotice)),.pop,.ideMenu,.palette,.dividing,dialog[open]'))issues.push('modal')
  if(!${idle===true}&&issues.length===1&&issues[0]==='draft'&&sync==='saved'&&mirror.draftRevision)
    return {draftRevision:mirror.draftRevision}
  return issues.length?issues:true
})()`
export async function rendererReasons(main,quick,idle=false,verifyDraft){
  let proof,finished=false,changed=false
  const inspect=async(w,role,recheck)=>{
    try{
      if(!w||w.isDestroyed()||w.webContents.isDestroyed())return role==='quick'?[]:['main']
      const result=await w.webContents.executeJavaScript(probe(idle))
      if(finished||w.isDestroyed()||w.webContents.isDestroyed())return [role]
      if(result===true)return role==='main'&&recheck&&proof?['changed']:[]
      if(!idle&&role==='main'&&typeof result?.draftRevision==='string'){
        if(recheck&&proof!==result.draftRevision)return ['changed']
        proof=result.draftRevision
        return /^[a-f0-9]{64}$/.test(result.draftRevision)&&verifyDraft?.(result.draftRevision)===true?[]:['draft']
      }
      if(role==='quick'||!Array.isArray(result)||!result.length)return [role]
      return result.map(key=>typeof key==='string'&&(key==='dirty'||Object.hasOwn(surface,key))?key:'main')
    }catch{return [role]}
  }
  let timer
  const guard=new Promise(resolve=>{timer=setTimeout(()=>resolve(['timeout']),1700);timer.unref?.()})
  // A quick window can answer well after the main window, or vice versa.
  // A clean first snapshot is provisional. Ask both again under the original
  // timeout. Observe key-down only, without capturing any text or key values.
  const watched=[]
  const input=(_,event)=>{if(event?.type==='keyDown')changed=true}
  const round=async again=>(await Promise.all([inspect(main,'main',again),inspect(quick,'quick',again)])).flat()
  const check=async()=>{
    const reasons=await round(false)
    if(reasons.length||finished)return reasons
    if(changed)return ['changed']
    return quick?round(true):[]
  }
  try{
    for(const w of [main,quick]){
      if(!w||w.isDestroyed())continue
      const wc=w.webContents
      if(!wc.isDestroyed()&&wc.on&&wc.off){
        wc.on('before-input-event',input)
        watched.push(wc)
      }
    }
    const result=await Promise.race([check(),guard])
    return changed&&!result.length?['changed']:result
  }catch{return ['main']}
  finally{
    finished=true
    clearTimeout(timer)
    for(const wc of watched)wc.off('before-input-event',input)
  }
}
export async function rendererClear(main,quick,idle=false){
  return !(await rendererReasons(main,quick,idle)).length
}
export async function inspectInstall(snapshot,main,quick,idle=false,verifyDraft,quickNow){
  const before=installReasons(snapshot(),idle)
  if(idle&&before.length)return before
  const windows=await rendererReasons(main,quick,idle,verifyDraft)
  const next=quickNow?.()
  if(next&&next!==quick&&!next.isDestroyed())windows.push('changed')
  return [...new Set([...before,...windows,...installReasons(snapshot(),idle)])]
}
