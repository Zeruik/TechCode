// Shared by the renderer and backend. Addresses are never interpolated into shell commands.
export const localPresets=[
  {name:'Ollama',kind:'ollama',url:'http://127.0.0.1:11434'},
  {name:'LM Studio',kind:'compatible',url:'http://127.0.0.1:1234/v1'},
  {name:'llama.cpp',kind:'compatible',url:'http://127.0.0.1:8080/v1'},
  {name:'vLLM',kind:'compatible',url:'http://127.0.0.1:8000/v1'}
]
export function localEndpoint(service=localPresets[0]){
  const {url,kind}=service
  // Check raw input before URL normalization. No userinfo, encoded bytes, DNS,
  // query, fragments, dot segments, IPv4 aliases, backslashes or secrets.
  const m=typeof url==='string'&&url.length<=240&&
    /^(https?):\/\/(127\.0\.0\.1|localhost|\[::1\])(?::([1-9]\d{0,4}))?((?:\/[a-z0-9_-]{1,31})*)\/?$/i.exec(url)
  if(!['ollama','compatible'].includes(kind)||!m||Number(m[3])>65535||
     /(?:sk-|key_|github_pat_|gh[pousr]_|xox[baprs]-|AKIA|ASIA|AIza|token|secret|password)/i.test(m[4]))
    throw Error('请填写不含密钥的本机回环地址。')
  const base=new URL(url)
  if(base.hostname==='localhost')base.hostname='127.0.0.1'
  return {kind,url:base.origin+m[4]}
}
export function localProfile(service,model=service?.model){
  const endpoint=localEndpoint(service)
  const settings=(!service?.model||service.model===model)?service:{}
  const context=settings?.context??0
  if(!Number.isInteger(context)||context!==0&&(context<4096||context>2097152))
    throw Error('上下文上限需为 4096 至 2097152 之间的整数。')
  const compatible=endpoint.kind==='compatible'
  const tune=!compatible&&settings?.tune===true,layers=settings?.layers
  if(tune&&layers!=null&&(!Number.isInteger(layers)||layers<0||layers>512))throw Error('GPU 层数必须在 0 至 512 之间。')
  return {...endpoint,model,context,...(tune?{tune,...(layers!=null?{layers}:{})}:{}),...(compatible&&settings?.vision?{vision:true}:{}),manual:compatible&&settings?.manual===true,
    chatOnly:compatible&&settings?.chatOnly===true}
}
export const endpointKey=service=>JSON.stringify(localEndpoint(service))
export const localContextKey=(service,model)=>JSON.stringify([endpointKey(service),model])
export function savedLocalProfile(service,model,contexts){
  const profile=localProfile(service,model)
  if(service?.model===model)return profile
  return localProfile({...profile,context:contexts?.[localContextKey(service,model)]??profile.context},model)
}
export const localStamp=s=>JSON.stringify(localProfile(s.localService,s.models.local))
export const chatLocal=chat=>chat?.options?.localService||
  (chat?.phoneHome?chat.turns?.findLast(t=>!t.transferred&&!t.timer&&(t.sourceProvider||chat.provider)==='local')?.localService:chat?.turns?.at(-1)?.localService)
export function modelKey(s,provider=s.provider,model=s.models[provider]){
  if(provider==='relay')return 'relay/'+s.relay+'#'+model
  const e=provider==='local'&&localEndpoint(s.localService)
  // Preserve old Ollama preferences in place.
  return e&&(e.kind!=='ollama'||e.url!==localPresets[0].url)?
    'local/'+e.kind+'#'+e.url+'#'+model:provider+'/'+model
}
