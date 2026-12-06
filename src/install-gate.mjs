export function installBlocked(s,idle=false){
  if(s.dirty||s.jobs||s.terminals||s.control||s.lock||s.review||s.audio||s.evolving||s.naming||s.computer||s.scheduling)return true
  return !!(idle&&(s.tabs||s.soon||s.deferred||s.seconds<300||!s.enabled||!s.download||!s.idle))
}
export async function rendererClear(main,quick,idle=false){
  const clean=async(w,role)=>{
    if(!w||w.isDestroyed()||w.webContents.isDestroyed())return role==='quick'
    const code='document.documentElement.dataset.updateClear === "1"'+(idle?' && !document.querySelector(".scrim:not(:has(.autoUpdateNotice)),.pop,.ideMenu,.palette,.dividing,dialog[open]")':'')
    try{return (await w.webContents.executeJavaScript(code))===true}catch{return false}
  }
  const guard=new Promise(r=>{const id=setTimeout(()=>r(false),1700);id.unref?.()})
  return Promise.race([Promise.all([clean(main,'main'),clean(quick,'quick')]).then(a=>a.every(Boolean)),guard])
}
