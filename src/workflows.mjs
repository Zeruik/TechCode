import {hasSecret,redact,validateModel,effortFor,effortLabels,modes,providers} from './providers.mjs'
import {chatLocal,endpointKey} from './local-profile.mjs'
import {taskOptions} from './team.mjs'
import {timerWriteGrant} from './full-consent.mjs'
import {future} from './timers.mjs'
import {forecastCity,zoneName,scheduleLevels} from './weather-plan.mjs'
import {inside} from './paths.mjs'
import fs from 'node:fs'
import path from 'node:path'

export function config(s,a,store){
  const project=a.project||s.project,provider=a.provider||s.provider,mode=a.mode||s.mode,chat=a.chat||null
  const model=validateModel(provider,a.model||s.models[provider])
  if(!(s.projects.includes(project)||s.standalone&&s.project===project||[...store.history.values()].some(c=>c.standalone&&c.project===project))||!Object.hasOwn(modes,mode))throw Error('请选择有效项目和权限。')
  if(chat){
    const row=store.history.get(chat)
    if(row?.provider!==provider||row.project!==project)throw Error('只能续接同一平台、同一项目中的对话。')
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
export async function propose(c,args,ask,store,timers,view){
  const {project,model,mode,provider}=c
  const {title,prompt,rule,target}=args
  const label={once:'仅一次',hour:'每小时',day:'每天',work:'周一至周五',week:'每周'}
  let time=Date.parse(args.time)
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
  const effort=scheduleLevels({list:[c.effort]},provider,c.localService,city)[0]
  const cfg=config(view(),{project,provider,model,mode,effort,chat,prompt,weatherCity:city,writes:!c.companion&&!c.worker&&!c.plan&&target==='current'&&c.mode==='review'},store)
  cfg.team={enabled:false};cfg.policy={writes:!!cfg.timerGrant,questions:'none'}
  const zone=zoneName()
  await ask([title,label[rule]+' · '+new Date(time).toLocaleString('zh-CN')+' · '+zone,project,
    chat?'继续本对话 · '+store.history.get(chat).title:'每次新建对话',
    providers[provider].brand+' · '+model+' · 思考 '+effortLabels[cfg.effort],
    modes[cfg.mode]+' · 单 Agent'+(provider==='local'?'':' · 云端按用量计费'),
    ...(city?[]:[cfg.timerGrant?'沿用当前授权，自动写入本项目普通文档及部分源码。撤权后停止自动写入。':
      cfg.mode==='read'?'仅读取项目，不写入。':'文档修改需逐次确认。',
      '不继承完全访问。命令和网页操作不能自动批准，不能控制屏幕。']),
    ...(city?['每次仅向 Open-Meteo 查询「'+city+'」及对应坐标，不附带对话历史。仅限非商业用途。']:[]),
    '按电脑当地时间运行。退出、休眠或对话忙时跳过，不补跑。','',prompt].join('\n'))
  c.signal.throwIfAborted()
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
export function shareRows(chat){
  return (chat?.turns||[]).filter(t=>!omitNotes(t)&&t.status==='done').slice(-100).reverse().map(t=>{
    const answer=t.items.filter(i=>i.kind==='text').map(i=>i.content).join('\n')
    const clean=value=>redact(value).replace(/\b(?:gh[pousr]_\w{12,}|github_pat_[\w]+|key_[\w-]{12,})\b/g,'[已隐藏]').replaceAll(chat.project,'[项目]')
    const v=clean('用户\n'+t.prompt+'\n助手\n'+answer)
    return {id:t.id,at:t.at,title:clean(t.prompt).slice(0,75),text:v.slice(0,22000),cut:v.length>22000}
  })
}
export function accept(chat,turn){
  const t=chat.turns.find(t=>t.id===turn)
  if(omitNotes(t))throw Error('本轮不计入记忆，无法提炼技能。')
  if(!t||t.status!=='done')throw Error('仅可验收已完成的任务。')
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
