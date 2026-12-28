// Only the original user command is an instruction. Window text, agent
// replies and clipboard data never contribute to the grant.
import {windowRequest,matchingWindows,namedButtons} from './window-request.mjs'

const numbers='零一二三四五六七八九十'
const display=/^(?:(主|副|左|右|上|下|另)(?:边|侧|面)?(?:外)?(?:那|一|另)?(?:块|个|台)?(?:显示器|屏幕|屏)|([左右])(?:边|侧)(?=的)|第?([一二三四五六七八九十1-9])(?:块|台|个|号)?(?:显示器|屏幕|屏)|(?:显示器|屏幕|屏)\s*([一二三四五六七八九十1-9]))\s*(?:上)?(?:的)?\s*/u
const prefix=/^(?:你(?=帮我|给我|自己|先|去|在|替我))?(?:麻烦你|麻烦|请你|请)?(?:帮我|给我|替我)?(?:自己|自动)?(?:找(?:一下)?窗口[，,、 ]+)?/u
const verb=/^(?:先|然后|接着|再|最后)?(?:自己|自动)?(?:先)?(?:切换到|切到|切回|回到|去|到|在|找一下|找到|找出|操作|打开并切到|帮我看看|看一下|看看|查看)?\s*/u
const action=/^(.{1,85}?)\s*(?:的?窗口)?(?:里面|里|中)?[，,\s]*(?:并且|并|然后)?\s*(?:帮我|给我|替我)?\s*(点击一下|点一下|点击|点开|点下|点|按一下|按下|按(?=\s*(?:数字|[零一二三四五六七八九0-9“「"]|加号|减号|乘号|除号|等于|小数点))|取消勾选|勾选|标出|指一下|查看|输入|拖动|调整窗口|最大化|还原窗口|(?:往|向)?[上下]?滚动|切换到)(.*)$/u
const skip=/不必|没让|不允许|切勿|教程|没必要|请勿|[？?\r\n\p{C}]|不要|不用|别点|无需|禁止|能不能|可不可以|如果|否则|是否|怎么|如何|假如|先别|不许|勿点|能否|[吗么][。！!]?$/u

// Explicit observation requests remain read-only even when no title is
// recognizable and the model has to pick from the display catalogue.
export const guideOnly=text=>typeof text==='string'&&
  /(?:别|不要|不用|不要再|无需|不许|禁止|切勿|暂不|勿|不能)(?:帮我|你|自动|实际|真的|直接|替我|自己|再|去|动手|进行|执行|给我|\s)*(?:点|按|动|操[作控]|控制|修改|填|写|输入|执行|接管|碰|切换)|仅(?:需|限)?(?:指引|提示|标出|标注|查看|观察|告诉我)|只(?:需要|需|想|是|用|想让你|要)?(?:看一下|看看|看屏|看一眼|看，|看,|读|指引|标出|标注|提示|指出|观察|告诉我)|\b(?:do not|don't|never)\s+(?:click|type|touch|interact|press|modify|control)\b|\b(?:read[- ]only|(?:guide|observe) only)\b/iu.test(text)

// Spoken commands often put the verb first or last. Only split at a
// possessive boundary. Never infer labels from coordinates or nearby text.
const clickVerb='(?:点击一下|点一下|点击|点开|点下|按一下|按下|点)'
const leading=new RegExp('^('+clickVerb+'|取消勾选|勾选)\\s*(.+?)(?:窗口)?(?:里|中|上)?的([^的]+)$','u')
const trailing=new RegExp('^(?:把|将)(.+?)(?:窗口)?(?:里|中|上)?的([^的]+?)('+clickVerb+'|取消勾选|勾选)$','u')
function part(input){
  const original=input.replace(verb,'')
  const initial=display.exec(original)
  // A lookup verb after the monitor still belongs to the command.
  const text=initial?original.slice(initial[0].length).replace(/^(?:帮我|给我|替我)?(?:找一下|找到|找出|找|切换到|切到|操作|去|到)\s*/u,''):original
  const before=leading.exec(text)||/^(点击一下|点击|点一下|点开|按一下|勾选|取消勾选)(.{2,45}?)\s*((?:「[^「」]+」|“[^“”]+”|"[^"]+")(?:按钮|按键|键)?)$/u.exec(text),after=trailing.exec(text)
  const body=before||after?(initial?.[0]||'')+(before?before[2]+before[1]+before[3]:after[1]+after[3]+after[2]):(initial?.[0]||'')+text
  const screen=display.exec(body)
  const qualifier=screen?.[1]||screen?.[2]||screen?.[3]||screen?.[4]
  const scoped=screen?body.slice(screen[0].length):body
  const match=action.exec(scoped)
  if(!match&&!/看一下|看看|查看/u.test(input.slice(0,input.length-body.length)))return
  const name=(match?match[1]:scoped).trim().replace(/^「([^「」]+)」$|^“([^“”]+)”$|^"([^"]+)"$/u,'$1$2$3')
  if(name.length<2||name.length>80||/[，,。；;？?「」“”"]|内置浏览器|本对话|当前|屏幕|^别|^让|先去|然后/u.test(name))return
  const op=match?.[2]||'查看'
  const isClick=/^(点|按)/u.test(op)
  const button=match?.[3].trim().replace(/^((?:「[^「」]+」|“[^“”]+”|"[^"]+"))\s*(?:按钮|按键|键)$/u,'$1')
  if((isClick||op.includes('勾选'))&&(!button||/[，,。；;]|然后|接着|再去|再点击|并且|接下来/u.test(button)))return
  return {name,qualifier,verb:isClick?'点击':op,button}
}

export function screenIntent(prompt){
  if(typeof prompt!=='string'||prompt.length>800||skip.test(prompt)||guideOnly(prompt))return
  const text=prompt.trim().replace(prefix,'').replace(/[。！!]$/u,'')
  // An explicit request to open a supported system app is distinct from
  // finding a running window. No model-supplied paths, arguments or URLs.
  const open=/^(?:先)?打开(计算器|记事本)[，,\s]*(?:(?:然后|并且|并|接着|再|先)\s*)?(?:帮我|替我|给我)?((?:点|按).+)$/u.exec(text)
  if(open){
    const request=screenIntent('在'+open[1]+open[2])
    const buttons=namedButtons(request),calc=open[1]==='计算器'
    if(!buttons||!request.verbs||request.names.some(n=>n!==open[1])||request.qualifiers.some(Boolean)||
      request.verbs.some(v=>v!=='点击')||buttons.some(b=>!(calc?/^\d$/u:/^(?:查看|编辑|格式|缩放|放大|缩小)$/u).test(b)))return
    return {...request,launch:calc?'calculator':'notepad'}
  }
  // Keep the original paired instruction grammar, including quoted titles.
  const legacy=windowRequest(prompt)
  if(legacy?.names&&!legacy.buttons)return legacy
  const parts=text.split(/[，,。；;\s]*(?:然后|接着|最后|再)(?:再)?(?:自己|自动|帮我|替我|给我)?\s*(?=到|去|切到|切换到|切回|回去|回到|在|找到|找一下|找出|主屏|副屏|左屏|右屏|另一|点|按|勾选|取消勾选|把|将)/u)
  if(parts.length>8)return
  const entries=[]
  for(const segment of parts){
    // “切回来” only identifies the preceding distinct app in this
    // instruction. Never use the system activation order or an older turn.
    const back=/^(?:切回来|切回去|回去|切回上一个窗口|回到上一个窗口)[，,\s]*(?=点|按|取消勾选|勾选)/u.exec(segment)
    let entry=back?undefined:part(segment)
    // An omitted subject may only refer to the immediately preceding
    // uniquely bound target. Resolve again at dispatch, never use focus.
    if(!entry&&entries.length){
      const actionText=back?segment.slice(back[0].length):segment
      const next=/^(?:点击一下|点一下|点击|点开|点下|点|按一下|按下|按|取消勾选|勾选)\s*([^，,。；;]{1,64})$/u.exec(actionText)
      const previous=entries.at(back?-2:-1)
      if(back&&(!previous||!entries.at(-1)||previous.name===entries.at(-1).name&&previous.qualifier===entries.at(-1).qualifier))return
      if(next&&previous&&!/的|窗口|屏幕|显示器|然后|接着|再点|再按|并且|换到/u.test(next[1])){
        const same=part('同一应用'+actionText)
        if(same)entry={...same,name:previous.name,qualifier:previous.qualifier,...(back?{back:true}:{same:true})}
      }
    }
    entries.push(entry)
  }
  if(entries.some(i=>!i))return parts.length===1?legacy:undefined
  const first=entries[0],qualifiers=entries.map(e=>e.qualifier)
  const clicks=entries.every(e=>['点击','勾选','取消勾选'].includes(e.verb))
  const guide=entries.every(e=>['查看','标出','指一下'].includes(e.verb))
  if(!clicks&&entries.some(e=>e.same||e.back))return
  return {names:entries.map(e=>e.name),qualifiers,
    ...(entries.some(e=>e.back)?{back:entries.map(e=>!!e.back)}:{}),
    ...(entries.some(e=>e.same)?{same:entries.map(e=>!!e.same)}:{}),guide,action:clicks?first.verb+first.button:text,
    ...(clicks?{buttons:entries.map(e=>e.button),verbs:entries.map(e=>e.verb)}:{})}
}

// Without the Skymouse button, accept only explicit, low-risk, named
// actions sent from the desktop. Re-parsed by the host at authorization.
export function quickScreenRequest(prompt){
  if(typeof prompt!=='string'||prompt.length>800||skip.test(prompt)||guideOnly(prompt)||
    /示例|举例|例子|假设|比如|讨论|告诉我|描述|教程|演示一下如何|翻译|解释|为什么|有哪些|能否|不想|暂不|能帮|可以吗|帮不帮|你说|我说|看能|是不是|只读|只看|不要|别|不用|勿|无需|禁止|不能|能不|[：:]/u.test(prompt))return
  const command=prompt.trim().replace(prefix,'').replace(/^(?:先)?(?:自己|自动)?/u,'')
  if(!display.test(command)&&!/^(?:打开(?:记事本|计算器)|在|到|去|找到|找出|找一下|切到|切换到|操作|把|将|点击|点一下|按一下|勾选|取消勾选)/u.test(command))return
  const request=screenIntent(prompt)
  if(!namedButtons(request))return
  const names=request.names||[request.name]
  if(names.some(name=>/^(?:全部|任何|所有|某个|这|那|任意|一个|新建|我的|这里|他|它|当前|这个|请|帮我|看|无法|不|先|去|打开)|(?:点一下|点击|取消勾选|勾选)/u.test(name)))return
  return request
}
function displayId(displays,token,previous){
  if(!token)return
  const digit=Number(token)||numbers.indexOf(token)
  if(digit>0)return displays[digit-1]?.id
  if(token==='另')return previous&&displays.length===2?displays.find(d=>d.id!==previous)?.id:undefined
  const matches=displays.filter(d=>{
    if(token==='主'||token==='副')return d.primary===(token==='主')
    // Resolve a side only if the monitor lies wholly on that side of the
    // other screens. A one-pixel y offset is not an "upper screen".
    return displays.length>1&&displays.every(other=>other===d||
      token==='左'&&d.x+d.width<=other.x||token==='右'&&d.x>=other.x+other.width||
      token==='上'&&d.y+d.height<=other.y||token==='下'&&d.y>=other.y+other.height)
  })
  return matches.length===1?matches[0].id:undefined
}
export function resolveScreenIntent(rows,request,displays){
  if(!request)return
  const hits=[],buttons=request.verbs&&namedButtons(request)
  for(const [i,name] of (request.names||[request.name]).entries()){
    const qualifier=request.qualifiers?.[i]
    const same=request.same?.[i]
    const back=request.back?.[i]
    const prior=back?hits.at(-2):same?hits.at(-1):undefined
    if((back||same)&&!prior||back&&prior===hits.at(-1))return {unique:false,hits:[],missing:true}
    const monitor=prior?prior.monitor:displayId(displays,qualifier,hits.at(-1)?.monitor)
    const candidates=matchingWindows(rows,name).filter(w=>!qualifier||monitor&&w.monitor===monitor)
    const hit=candidates[0]
    // Explicit A → B → A is a new step, never a replay of the first receipt.
    const returnClick=back&&i===2&&request.verbs?.[i]==='点击'&&request.verbs[0]==='点击'
    if(candidates.length!==1||prior&&hit!==prior||!returnClick&&hits.includes(hit)&&(
      !buttons||!buttons[i]||hits.some((w,j)=>w===hit&&buttons[i]===buttons[j])))
      return {unique:false,hits:[],missing:!candidates.length}
    hits.push(hit)
  }
  return {unique:true,hits,missing:false}
}
