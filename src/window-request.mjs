// This parser only suggests a local picker selection. It cannot issue a grant.
const aliases={
  '记事本':['notepad'],'计算器':['calculatorapp','calculator'],'画图':['mspaint'],
  'word':['winword'],'powerpoint':['powerpnt'],'wps':['wps','wpp','et'],
  'wps文字':['wps'],'wps演示':['wpp'],'wps表格':['et'],'谷歌浏览器':['chrome'],
  '微软浏览器':['msedge'],edge:['msedge'],vscode:['code'],'vs code':['code']
}
const normalize=s=>s.trim().toLowerCase().replace(/\.exe$/,'')
const validName=name=>name.length>=2&&!/内置浏览器|本对话|当前|屏幕|\p{C}/u.test(name)
export function windowRequest(prompt){
  if(typeof prompt!=='string'||prompt.length>800||/[\r\n\u202a-\u202e\u2066-\u2069]/u.test(prompt))return
  const input=prompt.trim().replace(/^(?:请)?(?:帮我)?(?:在|找到|切到|切换到|操作)(?:电脑上(?:的)?)?\s*/u,'')
  if(input===prompt.trim())return
  // Match two explicit clauses locally. Never treat arbitrary suffixes as other windows.
  const sequence=/^([^，,。；;「」\s]{2,40}?)\s*(?:窗口)?[，, ]*(点一下|点开|点击|勾选|取消勾选)([^，,。；;]{1,64})[，,；;]\s*(?:然后|接着|再)?(?:切换到|切到|找到|去|到|在)([^，,。；;「」\s]{2,40}?)\s*(?:窗口)?[，, ]*(点一下|点开|点击|勾选|取消勾选)([^，,。；;]{1,64})[。！!]?$/u.exec(input)
  if(sequence){
    const names=[sequence[1],sequence[4]]
    if(names.every(validName)&&normalize(names[0])!==normalize(names[1]))return {names,action:input,guide:false}
    return
  }
  // Require named, distinct windows and an explicit action for both.
  const pair=/^「([^「」]{1,80})」\s*(?:和|与|、)\s*「([^「」]{1,80})」(?:两个|这两个)?(?:窗口)?(?:里|中)?[，, ]*(?:分别|各)((?:点击|勾选|取消勾选|标出|指一下)[ ]*「[^「」]{1,64}」[。!！]?)$/u.exec(input)
  if(pair){
    const names=pair.slice(1,3).map(n=>n.trim())
    if(!names.every(validName)||normalize(names[0])===normalize(names[1]))return
    return {names,action:pair[3],guide:/^(标出|指一下)/u.test(pair[3])}
  }
  const match=/^(?:「([^「」]{1,80})」|“([^“”]{1,80})”|([a-zA-Z0-9 ._+-]{2,45}?(?:文字|演示|表格)?|[\p{Script=Han}]{2,24}?))\s*(?:的?窗口)?(?:里|中)?[，, ]*(?:然后)?((?:点一下|点开|点击|勾选|取消勾选|标出|指一下|滚动|输入|拖动|调整窗口|查看).+)$/u.exec(input)
  if(!match)return
  const name=(match[1]||match[2]||match[3]).trim()
  if(!validName(name))return
  if(match[3]&&/^\p{Script=Han}+$/u.test(name)&&!Object.hasOwn(aliases,name)&&
    !input.includes(name+'窗口')&&!input.includes(name+'的窗口')&&!/^(?:点一下|点击|勾选|取消勾选)/u.test(match[4]))return
  return {name,action:match[4],guide:/^(标出|指一下|查看)/u.test(match[4])}
}
export function matchingWindows(rows,name){
  if(!name)return []
  const key=normalize(name)
  const apps=Object.hasOwn(aliases,key)?aliases[key]:[key]
  return rows.filter(row=>apps.includes(normalize(row.app))||row.label.trim().toLowerCase()===name.toLowerCase())
}
export function resolveWindows(rows,request){
  const groups=(request.names||[request.name]).map(name=>matchingWindows(rows,name))
  const hits=[...new Set(groups.flat())]
  return {hits,unique:groups.every(g=>g.length===1)&&hits.length===groups.length,missing:groups.some(g=>!g.length)}
}
export function requestTargets(rows,request){
  if(!request)return
  const {hits,unique}=resolveWindows(rows,request)
  if(!unique||hits.length!==rows.length)return
  return hits.map(hit=>rows.indexOf(hit)+1)
}
