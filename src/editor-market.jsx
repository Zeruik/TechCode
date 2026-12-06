import {useState} from 'react'
import {Check, Palette, Search, Trash2,LoaderCircle} from 'lucide-react'
import {Dialog,IconBtn,call} from './widgets.jsx'
import {tr} from './i18n.mjs'
import './editor-market.css'

function Card({row:r,children}){
  return <article className="packCard">
    <header><Palette size={19}/><strong translate="no">{r.name}</strong><small>{r.version}</small></header>
    <code>{r.id}</code>
    {r.description&&<p translate="no">{r.description}</p>}
    {children}
  </article>
}
function License({row:r}){
  return <details><summary>{tr('许可证')} · {r.license}</summary><pre translate="no">{r.notice}</pre>
    <code>SHA-256 · {r.hash}</code></details>
}
export function CodeExtensions({info,close,refresh,children}){
  const [tab,T]=useState('installed'),[rows,R]=useState(null),[q,Q]=useState('')
  const [pending,P]=useState(null),[msg,M]=useState(null),[busy,B]=useState(false)
  const {active,items=[]}=info.packs||{}
  function reset(t){
    T(t);M(null);P(null)
  }
  async function run(fn){
    if(busy)return
    B(true);M(null)
    try{await fn()}catch(e){M({error:true,text:e.message})}finally{B(false)}
  }
  const review=(id,version)=>run(async()=>{
    const pack=await call('packReview',{id,version})
    if(!pack)return M({text:tr('已是最新版本')})
    P({pack,type:'install'})
  })
  const change=(type,row,index)=>run(async()=>{
    await call('packChange',{type,id:row?.id,token:row?.token,index,hash:row?.hash})
    await refresh()
    reset('installed')
  })
  const selected=(id,i)=>active?.id===id&&active.index===i
  const choices=[['installed',tr('已安装')],['vsx','Open VSX'],['ms','VS Code']]
  return <Dialog title="TechCode 扩展" close={close} styleName="marketDialog">
    <div className="packTabs">{choices.map(([key,name])=>
      <button className="btn" key={key} disabled={busy} aria-pressed={key===tab} onClick={()=>reset(key)}>{name}</button>)}</div>
    {tab!=='ms'&&<p className="fine">仅应用代码区的颜色，不运行扩展程序。其他扩展请在 VS Code 中安装。</p>}
    {tab==='vsx'&&!pending&&<form className="extSearch" onSubmit={e=>{e.preventDefault();run(async()=>R(await call('packSearch',{q})))}}>
      <div className="inputField"><Search size={16}/><input value={q} autoFocus maxLength={120} disabled={busy}
        placeholder="搜索配色主题" onChange={e=>Q(e.target.value)}/></div>
      <button className="btn" disabled={busy}>搜索</button>
    </form>}
    {busy&&<LoaderCircle className="spin" size={17}/>}
    {msg&&<span role="status" className={msg.error?'fine danger':'fine'}>{tr(msg.text)}</span>}
    <section className="packScroll" key={pending?.pack.id||tab}>
      {tab==='ms'?children:pending?<Card row={pending.pack}>
        {pending.pack.palettes?.map(({label,base,colors,rules},i)=><div className="swatch" key={i} style={{
          background:colors['editor.background']||(base==='vs'?'#fff':'#1e1e1e'),
          color:colors['editor.foreground']||(base==='vs'?'#333':'#eee')}}>
          <span translate="no">{label}</span>{rules.slice(0,7).map(r=><i key={r.token} style={{background:'#'+r.foreground}}/>)}
        </div>)}
        <License row={pending.pack}/>
      </Card>:tab==='vsx'?<>
        {rows===null?<p className="fine">点击搜索获取 Open VSX 目录。</p>:
          !rows.length?<p className="fine">没有匹配的结果</p>:
          rows.map(r=><Card key={r.id} row={r}><footer>
            <button className="btn" disabled={busy} onClick={()=>review(r.id,r.version)}>{items.some(x=>x.id===r.id)?tr('检查更新'):tr('预览安装')}</button>
          </footer></Card>)}
      </>:<>
        <button className="btn" aria-pressed={!active} disabled={busy} onClick={()=>change('reset')}>
          {!active&&<Check size={15}/>}跟随界面配色</button>
        {!items.length&&<button className="btn" onClick={()=>reset('vsx')}>浏览主题</button>}
        {items.map(r=><Card key={r.id} row={r}>
          <footer>{r.labels.map((l,i)=><button className="btn" key={i} disabled={busy} aria-pressed={selected(r.id,i)} onClick={()=>change('use',r,i)}>
            {selected(r.id,i)&&<Check size={15}/>}<span translate="no">{l}</span></button>)}</footer>
          <License row={r}/>
          <footer>
            <button className="link" disabled={busy} onClick={()=>review(r.id)}>检查更新</button>
            <IconBtn icon={Trash2} label="卸载" disabled={busy} onClick={()=>P({type:'remove',pack:r})}/>
          </footer>
        </Card>)}
      </>}
    </section>
    {pending&&<div className="actionrow">
      <button className="btn" disabled={busy} onClick={()=>reset(tab)}>取消</button>
      <button className="btn primary" disabled={busy} onClick={()=>change(pending.type,pending.pack)}>
        {pending.type==='remove'?tr('确认卸载'):tr('确认安装')}</button>
    </div>}
  </Dialog>
}
