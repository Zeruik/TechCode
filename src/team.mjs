import {efforts,effortFor,validateModel,hasSecret} from './providers.mjs'
import {windowFor} from './context.mjs'
import {modelKey,localProfile} from './local-profile.mjs'
export const version='2.11.0'
export const avatars=['小橘','青蛙','企鹅','小熊','白兔','狐狸','考拉','章鱼','熊猫','小猪','小鸡','猫头鹰','恐龙','雪犬','瓢虫','蜜蜂','鲸鱼','小红']
export const defaultAvatar=17
export const portrait=(i=defaultAvatar)=>i===0?'./xiaoju.webp':Number.isInteger(i)&&i>0&&i<defaultAvatar?'./agent-'+i+'.webp':'./xiaohong.webp'
const placeholder=/^(?:子?任务|子\s*agent|agent|worker|sub)?\s*[0-9一二三四五六七八九十甲乙丙丁戊己庚辛壬癸]{0,2}$/i
export function agentName(name){
  if(typeof name!=='string'||!/^[\p{L}\p{N} ·_-]{1,16}$/u.test(name.trim())||hasSecret(name))throw Error('名字请用 1–16 个汉字、字母或数字。')
  return name.trim()
}
// Sub-agents must be named by function. The lead keeps the user's chosen name,
// which may legitimately be a single character or a number.
export function workerName(name){
  const v=agentName(name)
  if(placeholder.test(v))throw Error('请按职能给子 Agent 命名，例如架构师、前端实现、后端接口、测试核对、文档整理；不要用甲、乙、丙或子任务一这类占位名。')
  return v
}
export const leadFor=s=>s.lead||{name:'小红',avatar:defaultAvatar,automatic:false}
export const policyFor=s=>({writes:false,questions:'auto',...(s.policies?.[s.project]||{})})
export const teamKey=s=>modelKey(s)
export function workerLevels(provider,model,meta){
  if(!meta||provider==='relay'&&!meta.levels?.length||provider==='local'&&meta.workerSafe===false)return []
  const allowed=['enabled','medium','high','xhigh','max']
  return efforts(provider,model,meta).filter(v=>allowed.includes(v))
}
export function workerModels(s){
  const {provider:p}=s
  const present=s.catalog?.[p]?.items||[]
  const model=s.models[p]
  const rows=p!=='local'&&model&&s.saved?.[p]&&!present.some(m=>m.id===model)?[{id:model},...present]:present
  return rows.filter(m=>{
    if(p==='local'&&m.id!==s.models[p])return false
    try{validateModel(p,m.id);return workerLevels(p,m.id,m).length>0}catch{return false}
  })
}
export const levelsFor=(s,m)=>workerLevels(s.provider,m,workerModels(s).find(t=>t.id===m))
export function teamFor(s){
  const p=s.provider,saved=s.teams?.[teamKey(s)]
  const limit=s.agentLimit??10
  if(saved?.model)return saved.provider===p&&p==='local'&&!levelsFor(s,saved.model).includes(saved.effort)?
    {...saved,limit,enabled:false}:{...saved,limit}
  const candidates=workerModels(s)
  const pref=p==='openai'?['gpt-6.1-sol','gpt-6.2-sol']:p==='deepseek'?['deepseek-flash']:[]
  const model=[...pref,s.models[p]].find(v=>candidates.some(m=>m.id===v))||candidates[0]?.id||''
  const list=levelsFor(s,model)
  const prior=s.current?.turns?.findLast(t=>!t.timer&&t.model===s.models[p])?.team
  const enabled=!!list.length&&(saved?.enabled??prior?.enabled??true)
  return {enabled,provider:p,model,effort:list[0]||'',limit,faces:saved?.faces||[]}
}
export function validateTeam(s,opt=teamFor(s)){
  const faces=opt.faces||[]
  if(!Array.isArray(faces)||faces.length>10||new Set(faces).size!==faces.length||faces.some(i=>!Number.isInteger(i)||!avatars[i]))throw Error('头像选择无效。')
  if(!opt.enabled)return {enabled:false,faces}
  const {provider,model,effort,limit}=opt
  const cross=provider!==s.provider,worker={...s,provider}
  if(cross&&(opt.cross!==true||provider!=='local'&&!s.saved?.[provider])||provider==='local'&&model!==s.models.local)throw Error('子 Agent 必须与主 Agent 使用同一平台，本地还必须使用同一模型。')
  if(!Number.isInteger(limit)||limit<1||limit>10)throw Error('一个任务最多 10 个子 Agent。')
  if(cross&&(provider==='relay'&&opt.relay!==s.relay||provider==='local'&&
     JSON.stringify(localProfile(opt.localService,model))!==JSON.stringify(localProfile(s.localService,model))))throw Error('接口已更改，请重新选择子 Agent。')
  if(!levelsFor(worker,model).includes(effort))throw Error('子 Agent 模型或思考档位不可用，请刷新目录并检查协作设置。')
  return {enabled:true,provider,model,effort,limit,faces,...(cross?{cross}:{}),...(provider==='local'?{localService:localProfile(s.localService,model)}:{}),
    ...(provider==='relay'?{relay:s.relay}:{}),window:windowFor(provider,model,workerModels(worker).find(m=>m.id===model))}
}
export function taskOptions(s){
  const {value,meta}=effortFor(s)
  return {...(s.provider==='relay'?{relay:s.relay}:{}),...(s.provider==='local'?{localService:localProfile(s.localService,s.models.local)}:{}),
    palette:s.palette||'red',lead:leadFor(s),team:validateTeam(s),policy:policyFor(s),effort:value,
    compact:s.compact!==false,forceCompact:!!s.current?.forceCompact,window:windowFor(s.provider,s.models[s.provider],meta)}
}
export function pickFace(wanted,used){
  return Number.isInteger(wanted)&&wanted>=0&&wanted<avatars.length&&!used.has(wanted)?
    wanted:avatars.findIndex((_,idx)=>!used.has(idx))
}
export const agentStatus={queued:'排队中',running:'执行中',approval:'待确认',done:'已完成',stopped:'已停止',error:'失败'}
