import {modelKey} from './local-profile.mjs'
export const providers = {
  openai: { title:'GPT', brand:'OpenAI', profile:'OpenAI', models:['gpt-6.2-sol','gpt-6.2-astra','gpt-5.4-mini'], endpoint:'api.openai.com', keys:'https://platform.openai.com/api-keys' },
  deepseek: { title:'DeepSeek', brand:'DeepSeek', profile:'DeepSeek', models:['deepseek-flash','deepseek-v4-pro'], endpoint:'api.deepseek.com', keys:'https://platform.deepseek.com/api_keys' },
  local: { title:'本地模型', brand:'本地模型', profile:'本地模型', models:['qwen3.5:4b'], endpoint:'127.0.0.1' }
}
export const toolLabels = {GoalStatus:'记录进度',Read:'读取文件', Glob:'查找文件', Grep:'搜索内容', Edit:'修改文件', Write:'写入文件', Bash:'运行命令',Delegate:'分派子 Agent',AskUser:'询问方案'}
export const modes = { review:'逐项确认', read:'只读分析' }
export const flashAlias = id => ['deepseek-v4-flash','deepseek-v4-flash-vision-exp'].includes(id)
export function displayModel(m='',meta) {
  if(meta?.name&&m.startsWith('deepseek-'))return meta.name.replaceAll('-',' ')
  if (m.startsWith('qwen')) return m.replace(/^qwen/,'Qwen ').replace(/:(\d+)b.*/,' · $1B')
  if (m.startsWith('gpt-')) return 'GPT-'+m.slice(4).replace(/-(sol|astra|mini)$/,(_,s)=>' '+s[0].toUpperCase()+s.slice(1))
  if (m==='deepseek-flash'||flashAlias(m)) return 'DeepSeek V4.1 Flash'
  if (m==='deepseek-v4-pro') return 'DeepSeek V4 Pro'
  return m || '选择模型'
}
export const effortLabels={auto:'默认',none:'关闭',enabled:'开启',minimal:'最小',low:'低',medium:'中',high:'高',xhigh:'极高',max:'最高'}
export function efforts(provider,model,meta){
  if(provider==='deepseek')return ['none',...(meta?.levels?.length?meta.levels:['low','high','max'])]
  if(provider==='local')return meta?.levels?.length?meta.levels:['none']
  if(meta?.levels?.length)return ['auto',...meta.levels.filter(v=>v!=='auto')]
  if(/^gpt-6/.test(model))return ['auto','low','medium','high','xhigh',...(/^gpt-6\.[12]-(astra|sol)/.test(model)?['max']:[])]
  if(/^gpt-5\.[1-6]/.test(model)&&!/pro|codex/.test(model))return ['auto','none','low','medium','high']
  if(/^(o[134]|gpt-5($|-|\.))/.test(model)&&!/pro/.test(model))return ['auto','low','medium','high']
  return ['auto']
}
export function effortFor(s,provider=s.provider,model=s.models[provider]){
  const meta=s.catalog?.[provider]?.items.find(m=>m.id===model)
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
export function toolName(id){return id?.startsWith('mcp__')?'调用插件':({Remember:'保存项目记忆',Schedule:'创建定时任务',CreateSkill:'创建技能',Browser:'操作浏览器'})[id]||toolLabels[id]||id}
export const redact=s=>String(s??'').replace(/sk-[\w-]{16,}/gi,'[密钥已隐藏]')
export const hasSecret = s => /sk-[\w-]{16,}/i.test(s)
export function validateModel(provider, id) {
  if (!Object.hasOwn(providers,provider) || typeof id!=='string' || !/^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,150}$/.test(id) || hasSecret(id)) throw Error('请输入有效的模型名称。')
  if (provider==='deepseek' && !/^deepseek-/.test(id)) throw Error('请选择 DeepSeek 模型。')
  if (provider==='openai' && !/^(gpt-|o\d|ft:gpt-|chatgpt-)/.test(id)) throw Error('请选择支持 Responses 和工具调用的 OpenAI 模型。')
  return id
}
export function validateKey(provider,key) {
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
