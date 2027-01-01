import {hasSecret,redact,validateModel,effortFor,effortLabels,modes,providers} from './providers.mjs'
import {chatLocal,endpointKey} from './local-profile.mjs'
import {taskOptions} from './team.mjs'
import {digest} from './task-ledger.mjs'
import {routeOf} from './phone-route.mjs'
import {timerWriteGrant} from './full-consent.mjs'
import {future} from './timers.mjs'
import {forecastCity,zoneName,scheduleLevels} from './weather-plan.mjs'
import {inside} from './paths.mjs'
import fs from 'node:fs'
import path from 'node:path'

export function config(s,a,store,origin){
  const project=a.project||s.project,provider=a.provider||s.provider,mode=a.mode||s.mode,chat=a.chat||null
  const model=validateModel(provider,a.model||s.models[provider])
  if(!(s.projects.includes(project)||s.standalone&&s.project===project||[...store.history.values()].some(c=>c.standalone&&c.project===project))||!Object.hasOwn(modes,mode))throw Error('请选择有效项目和权限。')
  if(chat){
    const row=store.history.get(chat)
    const source=origin&&row?.phoneHome&&store.get(chat)?.turns?.at(-1)
    const routed=source&&origin.chatId===chat&&origin.companion&&origin.companion===source.companion&&
      source.id&&origin.id===source.id&&source.phoneAuto===1&&source.phoneRoute===1&&!source.borrowed&&
      !source.transferred&&source.model===model&&routeOf(store.get(chat),source)===provider
    if(!row||row.archived||row.project!==project||row.provider!==provider&&!routed)
      throw Error('只能续接同一平台、同一项目中的对话。')
    if(provider==='relay'&&s.relay!==store.get(chat)?.turns.at(-1)?.relay)throw Error('接口已更改，请新建对话。')
    if(provider==='local'&&endpointKey(s.localService)!==endpointKey(chatLocal(store.get(chat))))throw Error('本机服务已更改，请新建对话。')
  }
  if(provider!=='local'&&!s.saved[provider])throw Error('请先配置模型密钥。')
  if(model!==s.models[provider]&&!s.catalog[provider]?.items?.some(m=>m.id===model))throw Error('模型不在此账户目录中，请先更新列表。')
  const next={...s,project,provider,models:{...s.models,[provider]:model},current:null}
  const city=a.weatherCity
  if(city&&city!==forecastCity(a.prompt))throw Error('请核对天气计划中的城市。')
  const list=scheduleLevels(effortFor(next),provider,s.localService,city)
  if(city&&provider==='local'&&!list.length)throw Error('本机模型不支持工具调用。')
  const effort=a.effort||list[0]
  if(!list.includes(effort))throw Error('定时任务需要开启思考。请选支持该档位的模型。')
  const cfg={...taskOptions(next),project,provider,model,mode,effort,chat}
  if(city)Object.assign(cfg,{weatherCity:city,mode:'read',team:{enabled:false},policy:{writes:false,questions:'none'}})
  if(!city&&chat&&store.get(chat)?.options?.mode==='read')cfg.mode='read'
  if(a.writes&&!city){
    const grant=timerWriteGrant(store.prefs,cfg,chat?store.get(chat):null)
    cfg.policy={...cfg.policy,writes:!!grant}
    if(grant)cfg.timerGrant=grant
  }
  return cfg
}
// Bind an explicit local start in the schedule header, never dates in the task body.
export function explicitStart(input,now=Date.now()){
  const m=/^(?:请|帮我|麻烦|给我|为我|\s)*(?:创建|新建|设置|添加|安排)(?:一下)?(?:一个)?(?:每天|每日)?(?:的)?(?:定时任务|定时计划|计划任务)[，,：:\s]*(?:从)?(今天|明天|后天)\s*(早上|上午|下午|晚上)?\s*(\d{1,2})(?:[:：](\d\d)|点(半|\d{1,2}分?)?)\s*(?:开始|起)(?=[，,。；;\s]|$)/u.exec(input)
  if(!m)return
  let hour=Number(m[3])
  const minute=m[5]==='半'?30:Number(m[4]||m[5]?.replace(/分$/u,'')||0)
  if(m[2]&&hour<=12){
    if(/下午|晚上/u.test(m[2])&&hour<12)hour+=12
    if(/早上|上午/u.test(m[2])&&hour===12)throw Error('请用 24 小时制确认开始时间。')
  }
  const date=new Date(now)
  date.setDate(date.getDate()+['今天','明天','后天'].indexOf(m[1]))
  date.setHours(hour,minute,0,0)
  if(date.getHours()!==hour||date.getMinutes()!==minute||+date<=now)
    throw Error('指定的开始时间已过或无效，请重新确认。')
  return +date
}

export async function propose(c,args,ask,store,timers,view){
  const {project,model,mode,provider}=c
  const {title,prompt,rule,target}=args
  const label={once:'仅一次',hour:'每小时',day:'每天',work:'周一至周五',week:'每周'}
  const start=explicitStart(c.prompt)
  if(start&&/每[天日]/u.test(c.prompt.split(/[，,：:]/u)[0])&&rule!=='day')
    throw Error('计划频率与指定的每天不一致，请重新确认。')
  let time=start??Date.parse(args.time)
  if(!['current','new'].includes(target)||!Object.hasOwn(label,rule)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(args.time)||!(time>Date.now())||!title?.trim()||!prompt?.trim()||title.length>56||prompt.length>18000||hasSecret(title+prompt))throw Error('请检查名称、内容、本机时间和频率。')
  if(rule==='work'&&[0,6].includes(new Date(time).getDay()))time=future(rule,time,time)
  // Reject conflicting destinations before computing the permission scope.
  // Never silently bind a proposal to a more privileged conversation.
  const request=(c.prompt||'').replace(/(?:不要|禁止|不得|别|勿|不必|无需|do not|don't|never)[^，。！？；,;.!?\n]*/gi,'')
  const here=/(?:在|到|回|续接|继续)(?:本|当前|这个|该)(?:对话|会话|聊天)|\bin (?:this|the current) (?:chat|conversation)\b/i.test(request)
  const fresh=/(?:每次|单独|另行)(?:都)?(?:新建|创建新|开新)(?:对话|会话|聊天)|\bin a new (?:chat|conversation)\b/i.test(request)
  if(here!==fresh&&here!==(target==='current'))
    throw Error(here?'用户指定在本对话执行，请用 target=current 重新提议。':'用户指定新建对话，请用 target=new 重新提议。')
  const chat=target==='current'?c.chatId:null
  if(provider==='relay'&&c.relay!==view().relay)throw Error('接口已更改，请新建对话。')
  if(provider==='local'&&endpointKey(c.localService)!==endpointKey(view().localService))throw Error('本机服务已更改，请新建对话。')
  if(target==='current'&&!chat)throw Error('没有可续接的对话。')
  const city=forecastCity(prompt)
  const remote=!!c.companion&&!city
  function validatePhone(){
    if(c.companion&&(!chat||!c.phoneLive?.()||c.hasInserts?.()))throw Error('手机授权或任务已变化，请重新发送。')
    if(remote&&(!chat||c.mode!=='review'||c.worker||c.plan||c.timer||c.chatOnly||c.goal||c.workPermit||
      !c.phoneLive?.()||c.readOnly?.()||c.phoneAccess==='read'))throw Error('手机任务或授权范围已变化，请重新确认。')
  }
  validatePhone()
  const effort=scheduleLevels({list:[c.effort]},provider,c.localService,city)[0]
  const cfg=config(view(),{project,provider,model,mode,effort,chat,prompt,weatherCity:city,writes:!c.companion&&!c.worker&&!c.plan&&target==='current'&&c.mode==='review'},store,c.companion?c:null)
  if(c.companion){
    cfg.remoteOwner=digest([c.companion])
    if(store.history.get(chat)?.provider!==provider)cfg.phoneOrigin=c.id
  }
  if(c.companion&&city&&provider!=='local')cfg.phonePlan=true
  if(remote){
    cfg.phonePlan=true
    if(c.phoneTrusted&&c.phoneAccess==='auto'){
      cfg.phoneGrant=true
      const grant=timerWriteGrant(store.prefs,cfg,store.get(chat))
      if(grant)cfg.timerGrant=grant
    }
  }
  cfg.team={enabled:false};cfg.policy={writes:!!cfg.timerGrant,questions:'none'}
  const zone=zoneName()
  const description=[title,label[rule]+' · '+new Date(time).toLocaleString('zh-CN')+' · '+zone,project,
    chat?'继续本对话 · '+store.history.get(chat).title:'每次新建对话',
    providers[provider].brand+' · '+model+' · 思考 '+effortLabels[cfg.effort],
    modes[cfg.mode]+' · 单 Agent'+(provider==='local'?'':' · 云端按用量计费'),
    ...(remote?['手机发起 · 仅本对话。确认后该手机可调整名称、时间和频率，暂停或恢复。',
      cfg.timerGrant?'允许自动写入项目内普通文档（txt、md、csv、tsv、rst），不含源码、网页、命令或屏幕。':'写入需在电脑逐项确认，不含网页、命令或屏幕。',
      '配对失效后停止执行，请在电脑重新核对计划。']:city?[]:[cfg.timerGrant?'沿用当前授权，自动写入本项目普通文档及部分源码。撤权后停止自动写入。':
      cfg.mode==='read'?'仅读取项目，不写入。':'文档修改需逐次确认。',
      '不继承完全访问。命令和网页操作不能自动批准，不能控制屏幕。']),
    ...(c.companion&&city?[provider==='local'?'电脑保存此计划，手机断开后仍执行。':'每次执行将使用所选云模型额度。配对授权失效后停止。']:[]),
    ...(city?['每次仅向 Open-Meteo 查询「'+city+'」及对应坐标，不附带对话历史。仅限非商业用途。']:[]),
    '按电脑当地时间运行。退出、休眠或对话忙时跳过，不补跑。','',prompt]
  // Keep the absolute project path and desktop chat title off the handset.
  const preview=description.map((v,i)=>i===2?'':i===3?'仅在本对话执行':v).join('\n')
  const details=c.companion&&chat&&preview.length<=6000?{schedulePreview:preview}:undefined
  await ask(description.join('\n'),undefined,false,details)
  c.signal.throwIfAborted()
  validatePhone()
  if(zone!==zoneName())throw Error('电脑时区已改变，请重新确认定时任务。')
  if(cfg.timerGrant&&timerWriteGrant(store.prefs,cfg,store.get(chat))!==cfg.timerGrant)
    throw Error('对话权限已变化，请重新确认。')
  const id=timers.create({title,prompt,rule,time},cfg,Date.now(),c.companion?'phone':'model')
  return '定时任务已启用 · '+title+'\n'+label[rule]+' · 下次 '+new Date(time).toLocaleString('zh-CN')+' · '+zone+'\n'+
    (chat?'继续本对话':'每次新建对话')+' · 编号 '+id+'\n可在「定时任务」中修改或暂停。'
}
export function newProject(parent,name){
  if(typeof name!=='string'||!name.trim()||!(/^[\p{L}\p{M}\p{N} _.-]{1,70}$/u.test(name))||name.startsWith('.')||hasSecret(name))throw Error('请输入普通项目名称。')
  const root=inside(parent,name.trim(),true)
  if(fs.existsSync(root))throw Error('同名目录已存在，请打开已有项目。')
  fs.mkdirSync(root)
  return root
}
import {omitNotes} from './turn-privacy.mjs'
import {completedRun} from './run-projection.mjs'
export function shareRows(chat){
  return (chat?.turns||[]).filter(t=>!omitNotes(t)&&completedRun(t)).slice(-100).reverse().map(t=>{
    const answer=t.items.filter(i=>i.kind==='text').map(i=>i.content).join('\n')
    const clean=value=>redact(value).replace(/\b(?:gh[pousr]_\w{12,}|github_pat_[\w]+|key_[\w-]{12,})\b/g,'[已隐藏]').replaceAll(chat.project,'[项目]')
    const v=clean('用户\n'+t.prompt+'\n助手\n'+answer)
    return {id:t.id,at:t.at,title:clean(t.prompt).slice(0,75),text:v.slice(0,22000),cut:v.length>22000}
  })
}
export function accept(chat,turn){
  const t=chat.turns.find(t=>t.id===turn)
  if(omitNotes(t))throw Error('本轮不计入记忆，无法提炼技能。')
  if(!completedRun(t))throw Error('仅可验收已完成的任务。')
  t.accepted=Date.now()
  return t
}
export function saveWorkflow(root,{name,description,body}){
  if(!/^[a-z][a-z0-9-]{0,62}$/.test(name||'')||!description?.trim()||!body?.trim()||body.length>48000||description.length>280||hasSecret(description+body+name))throw Error('请检查技能名称、说明和步骤，避免包含密钥。')
  const file=inside(root,name+'/SKILL.md',true)
  if(fs.existsSync(file))throw Error('技能已存在，请使用新名称保存新版本。')
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(inside(root,file,true),'---\nname: '+name+'\ndescription: '+JSON.stringify(description)+'\n---\n\n'+body.trim()+'\n',{flag:'wx'})
}
