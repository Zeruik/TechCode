import {directDefaults,officialModel} from './official-models.mjs'
import {modelKey} from './local-profile.mjs'
const preset=(title,brand,models,base,keys,protocol='Chat Completions')=>({title,brand,profile:brand,models,base,keys,protocol,endpoint:new URL(base).host})
export const providers = {
  openai: { title:'GPT', brand:'OpenAI', profile:'OpenAI', models:directDefaults('openai'), endpoint:'api.openai.com', keys:'https://platform.openai.com/api-keys' },
  deepseek: { title:'DeepSeek', brand:'DeepSeek', profile:'DeepSeek', models:directDefaults('deepseek'), endpoint:'api.deepseek.com', keys:'https://platform.deepseek.com/api_keys' },
  local: { title:'本地模型', brand:'本地模型', profile:'本地模型', models:[], endpoint:'127.0.0.1' },
  glm:preset('GLM','Zhipu GLM',directDefaults('glm'),'https://open.bigmodel.cn/api/paas/v4','https://bigmodel.cn/usercenter/proj-mgmt/apikeys'),
  kimi:preset('Kimi','Moonshot',directDefaults('kimi'),'https://api.moonshot.cn/v1','https://platform.kimi.com/console/api-keys'),
  minimax:preset('MiniMax','MiniMax',directDefaults('minimax'),'https://api.minimax.cn/anthropic/v1','https://platform.minimax.cn/','Messages'),
  mimo:preset('MiMo','Xiaomi MiMo',directDefaults('mimo'),'https://api.xiaomimimo.com/v1','https://platform.xiaomimimo.com/'),
  anthropic:preset('Claude','Anthropic',directDefaults('anthropic'),'https://api.anthropic.com/v1','https://platform.claude.com/settings/keys','Messages'),
  grok:preset('Grok','xAI',directDefaults('grok'),'https://api.x.ai/v1','https://console.x.ai/'),
  relay:{title:'中转站',brand:'中转站',profile:'OpenAI 兼容',models:[],endpoint:'HTTPS',protocol:'Chat Completions'}
}
// A relay never shares a vendor slot. Validate the raw URL before normalization.
export function relayURL(value){
  const m=typeof value==='string'&&value.length<=240&&
    /^https:\/\/((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(?::([1-9]\d{0,4}))?((?:\/[a-z0-9_-]{1,31})*)\/?$/i.exec(value)
  if(!m||m[0]!==value||+m[2]>65535||/\.(local|internal|localhost|lan|arpa|home)$|(?:^|\.)xn--/i.test(m[1])||
    /(?:sk-|key_|github_pat_|gh[pousr]_|xox[baprs]-|AKIA|ASIA|AIza|secret|password)/i.test(value)||/\/(?:chat\/completions|models|responses)$/i.test(m[3]))
    throw Error('请输入不含密钥的 HTTPS 基础地址。')
  return new URL(value).origin+(m[3]||'/v1')
}
export function cloudBase(id,relay){
  if(!Object.hasOwn(providers,id)||id==='local')throw Error('未知服务商。')
  return id==='relay'?relayURL(relay):providers[id].base||(id==='openai'?'https://api.openai.com/v1':'https://api.deepseek.com')
}
export function cloudHeaders(id,key){
  validateKey(id,key)
  if(providers[id].protocol==='Messages')return {'x-api-key':key,'anthropic-version':'2023-06-01'}
  if(id==='mimo')return {'api-key':key}
  return {Authorization:'Bearer '+key}
}
export const toolLabels = {GoalStatus:'记录进度',Read:'读取文件', Glob:'查找文件', Grep:'搜索内容', Edit:'修改文件', Write:'写入文件', Bash:'运行命令',Delegate:'分派子 Agent',AskUser:'询问方案'}
export const modes = { review:'逐项确认', read:'只读分析' }
export const flashAlias = id => ['deepseek-v4-flash','deepseek-v4-flash-vision-exp'].includes(id)
export function visionFor(provider,model='',meta){
  if(typeof meta?.vision==='boolean')return meta.vision
  const declared=officialModel(provider,model)
  if(typeof declared?.vision==='boolean')return declared.vision
  if(provider==='deepseek')return model==='deepseek-flash'||flashAlias(model)
  const ids={openai:/^(?:gpt-(?:4o|4\.1|5|6)|o3(?:$|-\d)|o4-mini)/,glm:/^glm-(?:5\.4|5\.3-flash|4\.\dV)/i,
    kimi:/^kimi-k(?:3|2\.[56])/,anthropic:/^claude-(?:opus|sonnet|haiku|fable|3)/,grok:/^grok-4\.[3567]/,
    minimax:/^MiniMax-M[34]/i,mimo:/^mimo-v2(?:\.5|-omni|\.6-(?:pro|flash|pro-ultraspeed))$/}
  return !!ids[provider]?.test(model)
}
export function displayModel(m='',meta) {
  if(meta?.name&&m.startsWith('deepseek-'))return meta.name.replaceAll('-',' ')
  if (m.startsWith('qwen')) return m.replace(/^qwen/,'Qwen ').replace(/:(\d+)b.*/,' · $1B')
  if (m.startsWith('gpt-')) return 'GPT-'+m.slice(4).replace(/-(sol|astra|mini|luna|terra)$/,(_,s)=>' '+s[0].toUpperCase()+s.slice(1))
  if (m==='deepseek-flash'||flashAlias(m)) return 'DeepSeek V4.1 Flash'
  if (m==='deepseek-v4-pro') return 'DeepSeek V4 Pro'
  return m || '选择模型'
}
export const effortLabels={auto:'默认',none:'关闭',enabled:'开启',minimal:'最小',low:'低',medium:'中',high:'高',xhigh:'极高',max:'最高'}
export function efforts(provider,model,meta){
  if(provider==='deepseek')return ['none',...(meta?.levels?.length?meta.levels:['low','high','max'])]
  if(provider==='local')return meta?.levels?.length?meta.levels:['none']
  if(meta?.levels?.length)return ['auto',...meta.levels.filter(v=>v!=='auto')]
  const levels=officialModel(provider,model)?.levels
  if(levels)return ['auto',...levels]
  if(provider==='anthropic'&&/^claude-(opus|sonnet|haiku|fable)-([5-9]|4-[678])/.test(model))return ['auto','low','medium','high',...(/-(?:opus|sonnet|fable)-5/.test(model)?['xhigh','max']:/opus/.test(model)?['max']:[])]
  if(provider==='kimi'&&/^kimi-k3/.test(model)||provider==='glm'&&/^glm-5\.[34]/.test(model))return ['auto','low','high','max']
  if(provider==='minimax'&&/^MiniMax-M(4|3\.1)/i.test(model))return ['auto','low','medium','high','xhigh','max']
  if(provider==='minimax'&&/^MiniMax-M3/i.test(model))return ['auto','none','enabled']
  if(provider==='mimo'&&/^mimo-v2/.test(model)||provider==='glm'&&/^glm-(5|4\.[567])/.test(model)||
    provider==='kimi'&&/^kimi-k2\.[56]/.test(model))return ['auto','none','enabled']
  if(provider==='grok'&&/^grok-4\.[3567](?:$|-)/.test(model))return ['auto','low','medium','high',...(/^grok-4\.[67]/.test(model)?['xhigh']:[])]
  if(provider==='relay')return ['auto','low','medium','high']
  if(provider!=='openai')return ['auto']
  if(/^gpt-6/.test(model))return ['auto','low','medium','high','xhigh',...(/^gpt-6\.(?:[12]-(?:astra|sol)|3-astra)(?:-\d{4}-\d{2}-\d{2})?$/.test(model)?['max']:[])]
  if(/^gpt-5\.[1-6]/.test(model)&&!/pro|codex/.test(model))return ['auto','none','low','medium','high']
  if(/^(o[134]|gpt-5($|-|\.))/.test(model)&&!/pro/.test(model))return ['auto','low','medium','high']
  return ['auto']
}
export function effortFor(s,provider=s.provider,model=s.models[provider]){
  let meta=s.catalog?.[provider]?.items.find(m=>m.id===model)
  if(provider==='relay'&&s.vision?.[modelKey(s,provider,model)])meta={...meta,vision:true}
  const list=efforts(provider,model,meta)
  const fallback=provider==='deepseek'?(meta?.default||'high'):provider==='local'?list[0]:'auto'
  const defaultValue=list.includes(fallback)?fallback:list[0]
  const pref=s.effort?.[modelKey(s,provider,model)] || defaultValue
  return {meta,list,defaultValue,value:list.includes(pref)?pref:defaultValue}
}
// A catalog may return strengths in reverse order. Only expose reported values.
export function sliderLevels(list){
  const rank=['auto','none','minimal','low','enabled','medium','high','xhigh','max','ultra']
  const index=v=>rank.includes(v)?rank.indexOf(v):rank.length
  return [...new Set(list)].sort((a,b)=>index(a)-index(b))
}
export function toolName(id){return id?.startsWith('mcp__')?'调用插件':({UseSkill:'按需调用',Remember:'保存项目记忆',Schedule:'创建定时任务',Environment:'本机环境',Discover:'插件与技能',Search:'搜索',ImportExtension:'导入扩展',CreateSkill:'创建技能',CreateOffice:'创建文档',CreateVideo:'生成视频',Computer:'操作所选窗口',Browser:'操作浏览器'})[id]||toolLabels[id]||id}
const secrets=/(?:sk-|xai-|key_)[\w-]{16,}|\b[a-f0-9]{32}\.[a-z0-9_-]{12,}|\beyJ[\w-]{12,}\.[\w-]{12,}\.[\w-]{12,}/i
export const redact=s=>String(s??'').replace(new RegExp(secrets,'gi'),'[密钥已隐藏]')
export const hasSecret=s=>secrets.test(s)
export function validateModel(provider, id) {
  if (!Object.hasOwn(providers,provider) || typeof id!=='string' || !/^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,150}$/.test(id) || hasSecret(id)) throw Error('请输入有效的模型名称。')
  if (provider==='deepseek' && !/^deepseek-/.test(id)) throw Error('请选择 DeepSeek 模型。')
  if (provider==='openai' && !/^(gpt-|o\d|ft:gpt-|chatgpt-)/.test(id)) throw Error('请选择支持 Responses 和工具调用的 OpenAI 模型。')
  return id
}
export function validateKey(provider,key) {
  if(!Object.hasOwn(providers,provider)||provider==='local'||typeof key!=='string'||key!==key.trim())throw Error('请填写此平台的 API 密钥。')
  const known=key.startsWith('sk-ant-')?'anthropic':key.startsWith('sk-proj-')?'openai':key.startsWith('xai-')?'grok':null
  if(known&&known!==provider)throw Error('请填写此平台的 API 密钥。')
  if(!['openai','deepseek'].includes(provider)){
    if(!/^[A-Za-z0-9_.~+/-]{12,4096}={0,2}$/.test(key)||/^key_|^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(key))throw Error('请填写此平台的 API 密钥。')
    return
  }
  if (!['openai','deepseek'].includes(provider) || !/^sk-[\w-]{16,500}$/.test(key)) throw Error('请填写以 sk- 开头的完整 API 密钥。追踪编号不能用于连接。')
  if (provider==='deepseek' && !/^sk-[a-f0-9]{32}$/i.test(key)) throw Error('密钥格式与 DeepSeek 不符，请核对服务商。')
  if (provider==='openai' && /^sk-[a-f0-9]{32}$/i.test(key)) throw Error('这看起来是 DeepSeek 密钥，请切换配置。')
}
export function failure(status) {
  return ({
    400:'服务商拒绝了请求。请检查模型、输入长度与工具支持。',
    401:'密钥无效或已撤销。请更新此服务的密钥。',
    402:'账户余额不足，请到服务商控制台检查。',
    403:'访问被拒绝。请检查项目权限与服务地区。',
    404:'模型或接口不可用，请检查模型名称与访问权限。',
    413:'请求太大，请减少附件或开始新对话。',
    422:'该模型不支持本次输入，请调整模型或附件。',
    429:'达到速率或额度限制，请检查账户额度或稍后重试。'
  })[status] || ('服务暂时不可用（HTTP '+status+'）。')
}
