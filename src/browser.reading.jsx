import {useState,useEffect} from 'react'
import {Languages,BookOpen,RotateCcw} from 'lucide-react'
import {call} from './widgets.jsx'
import {language,tr} from './i18n.mjs'
const key='techcode.offlineTranslation',choice='techcode.translationModel'
const saved=k=>{try{return localStorage.getItem(k)||''}catch{return ''}}
const save=(k,v)=>{try{localStorage.setItem(k,v)}catch{}}
const notes={private:'仅翻译公开的无登录正文。此页保持原文。',same:'网页语言与界面相同。',empty:'没有可安全翻译的正文。',failed:'本机未返回有效译文。',unavailable:'没有可用的本机翻译模型。',changed:'页面内容已改变，请重新翻译。'}
export function useReading(s){
  const [auto,A]=useState(()=>saved(key)==='1'),[model,M]=useState(()=>saved(choice)),[manual,V]=useState({}),[seq,Q]=useState(0),[result,R]=useState({}),[visible,B]=useState(()=>!document.hidden)
  const token=JSON.stringify([s.id,s.url,s.revision,language(),model]),override=manual.token===token?manual.enabled:null
  const enabled=override??auto,eligible=!!s.id&&!!s.url&&!s.personal&&!s.handoff&&!s.busy&&!s.error
  useEffect(()=>{const f=()=>B(!document.hidden);document.addEventListener('visibilitychange',f);return ()=>document.removeEventListener('visibilitychange',f)},[])
  useEffect(()=>{
    if(!enabled||!eligible){R({});return}
    if(!visible||result.token===token&&result.status==='ready')return
    let active=true
    R({token,status:'working'})
    const timer=setTimeout(async()=>{
      const data=await call('web',{kind:'translate',tab:s.id,revision:s.revision,model}).catch(()=>({status:'failed'}))
      if(active)R({token,...data})
    },360)
    return ()=>{active=false;clearTimeout(timer);call('web',{kind:'cancelTranslation',tab:s.id}).catch(()=>{})}
  },[token,enabled,eligible,visible,seq])
  const value=eligible&&enabled&&result.token===token?result:{}
  return {auto,model,value,enabled,eligible,setAuto(n){save(key,n?'1':'0');A(n);V({})},setModel(n){save(choice,n);M(n)},toggle(n){V({token,enabled:n});Q(q=>q+1)}}
}
export function ReadingButton({r}){
  return <button disabled={!r.eligible} aria-pressed={r.value.status==='ready'} title="离线翻译" onClick={()=>r.toggle(!['working','ready'].includes(r.value.status))}>
    <Languages size={15}/>{tr(['working','ready'].includes(r.value.status)?'查看原文':'离线翻译')}</button>
}
export function ReadingNotice({r}){
  const v=r.value
  if(!v.status||['cancelled','ready'].includes(v.status))return null
  return <div className="readingNote" role="status"><Languages size={14}/><span>{tr(v.status==='working'?'正在本机翻译…':notes[v.status]||notes.failed)}</span>
    {v.status==='unavailable'&&<small>{tr('启动 Ollama，然后在终端运行')} <code>ollama pull qwen2.5:3b</code></small>}
    {['failed','changed','unavailable'].includes(v.status)&&<button className="btn" onClick={()=>r.toggle(true)}><RotateCcw size={12}/>{tr('重试')}</button>}</div>
}
export function ReadingPrefs({r}){
  const [models,Z]=useState([]),[loaded,L]=useState(false)
  async function list(){Z(await call('web',{kind:'translationModels'}).catch(()=>[]));L(true)}
  return <div className="readingPrefs">
    <label><input type="checkbox" checked={r.auto} onChange={e=>r.setAuto(e.target.checked)}/>自动翻译为界面语言</label>
    <p>只向本机 Ollama 发送少量公开正文。跳过个人标签、登录页和表单，译文只在内存中保留。</p>
    <div><select aria-label="本机翻译模型" value={r.model} onChange={e=>r.setModel(e.target.value)}>
      <option value="">{tr('自动选择本机模型')}</option>
      {[...new Set([r.model,...models])].filter(Boolean).map(m=><option key={m}>{m}</option>)}</select>
      <button className="btn" onClick={list}>检测本机模型</button></div>
    {loaded&&!models.length&&<p>{tr('启动 Ollama，然后在终端运行')} <code>ollama pull qwen2.5:3b</code></p>}
  </div>
}
export function ReadingArticle({v}){
  return <article className="readingArticle" aria-label="翻译阅读"><header><BookOpen size={16}/><b>翻译阅读</b><small>{v.model}</small></header>
    {v.clipped&&<small>仅显示部分正文</small>}
    {v.lines.map((s,i)=><p key={i} data-no-i18n>{s}</p>)}
  </article>
}
