import {hasSecret} from './providers.mjs'

// Recognize only a complete, read-only inventory question after the user has
// started the all-displays session. A mention of a specific document, UI
// content or a second action must not be mistaken for this local shortcut.
export function asksForDisplays(prompt){
  if(typeof prompt!=='string'||prompt.length>128||/\p{C}/u.test(prompt))return false
  const text=prompt.trim().replace(/[。！？.!?]+$/u,'')
  if(/^(?:please )?(?:list|show|tell me|what(?:'s| is| apps are| windows are)) (?:me )?(?:the )?(?:(?:open )?(?:apps|windows|applications) )?(?:running |open )?on (?:my |each |both )?(?:screens?|displays?|monitors?)$/iu.test(text))return true
  const question=text.replace(/\s+/gu,'').replace(/[,，、？?。]/gu,'')
    .replace(/^(?:请)?(?:帮我|给我|跟我)?(?:说一下|说说|看一下|看看|看下|告诉我|列一下|列出|描述一下|查一下)?/u,'')
    .replace(/(?:给我说说|跟我说说|说一下|说说看|说说|只读(?:不要点击)?|不用点击|不要点击|别点|不要操作|不要动|不用操作|告诉我)$/u,'')
  const screen='(?:现在|当前)?(?:我|我的)?(?:电脑)?(?:这|的)?(?:两块|两个|三块|三个|各个|每个|各|全部|所有)?(?:屏幕|显示器|屏|桌面)(?:上|里|中)?(?:分别|各自|各)?(?:现在|当前)?(?:都)?'
  const items='(?:应用(?:程序)?|软件|程序|窗口)'
  return new RegExp('^'+screen+'(?:有|打开了|开着|开了|运行着|显示了|能看到|看得见)(?:什么|啥|哪些|几个|多少)(?:样的)?(?:'+items+')?(?:啊|呀|呢)?$','u').test(question)
    ||/^(?:我|我的)?(?:电脑|桌面)?(?:现在)?(?:有|接了|连了|连接了|识别到)(?:几|多少)(?:块|个|台)?(?:屏幕|显示器|屏)$/u.test(question)
}

// Process names are untrusted. Do not retain handles, window captions or
// screenshots. Group only inside a display; the same app can be on both.
export function displayInventory(monitors,eligible){
  const heading='本机窗口清单 · '+monitors.length+' 块屏幕，'+eligible.length+' 个可识别窗口'
  const lines=monitors.map(({primary},i)=>{
    const names=new Map()
    for(const w of eligible){
      if(w.display!==i+1)continue
      const app=typeof w.app==='string'&&/^[\p{L}\p{N} +_-]{1,60}$/u.test(w.app)&&!hasSecret(w.app)?w.app.trim():''
      const name=app||'其他应用'
      names.set(name,(names.get(name)||0)+1)
    }
    const values=[...names].map(([name,count])=>name+(count>1?' × '+count:''))
    return '- 屏幕 '+(i+1)+(primary?'（主屏）':'')+'　'+(values.join('、')||'未发现完整可识别的窗口')
  })
  return [heading,'',...lines,'','仅统计完整位于各屏的可连接窗口。没有截屏、点击或调用模型。'].join('\n')
}
