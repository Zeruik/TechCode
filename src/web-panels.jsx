import {useState,useEffect} from 'react'
import {Bookmark,Clock3,ExternalLink,Globe,Lock,Monitor,PanelTop,Search,ShieldCheck,Star,Trash2,X} from 'lucide-react'
import {IconBtn} from './widgets.jsx'
import {tr,language} from './i18n.mjs'
import './web-panels.css'

export function LoginAssist({s,go,connect}){
  const h=s.handoff
  if(!h)return null
  const {external,kind,popup,waiting}=h
  const outside=kind==='external'
  const send=op=>go(op,{key:h.key})
  const label=outside?'已打开系统浏览器':kind==='google'?'Google 登录':popup?'网站弹窗':'登录协助'
  return <aside className="loginAssist" role="status">
    <div className="split">
      <strong className="inline"><ShieldCheck size={16}/> {tr(label)}</strong>
      <IconBtn size={15} label="取消" icon={X} onClick={()=>send('dismissLogin')}/>
    </div>
    {h.site&&<bdi translate="no" dir="ltr">{h.site}</bdi>}
    <p>{tr(outside?'请在系统浏览器完成登录。登录状态不会同步到这里。':
      kind==='google'&&h.site==='https://www.google.com'?'Google 登录需要系统浏览器，登录状态不会同步到内置浏览器。':
      kind==='google'?'Google 登录需要系统浏览器。打开原网站后再选 Google。要留在这里，可尝试网站的邮箱登录。':
      kind==='blocked'?'此弹窗无法加载。可在系统浏览器重新打开原网站。':
      popup?'请核对弹窗标题栏中的网站地址，再自行登录或授权。':
      kind==='finished'?'弹窗已关闭。请核实原网页是否已登录。':
      '请在网页中完成登录或验证。若无法弹出窗口，可改用系统浏览器。')}</p>
    {!outside&&h.canva==='cn'&&<p>可画中国版可在「其他登录方式」选择邮箱。需要 Google 时，可打开 Canva 国际版。两站的账号和作品可能不同。</p>}
    {!outside&&h.canva==='global'&&!popup&&kind!=='google'&&<p>用 Google 登录 Canva，或页面一直在验证时，请用系统浏览器。</p>}
    {outside&&connect&&<p>登录后，回到要操作的页面，再连接该窗口。下一轮可用支持图片的模型继续。</p>}
    {!outside&&waiting&&<small>AI 已暂停。请自行完成验证，再交回当前网页。</small>}
    <div className="loginActions">
      {popup&&<button className="btn" onClick={()=>send('showPopup')}><PanelTop size={14}/>显示弹窗</button>}
      {!s.personal&&!outside&&!popup&&external&&kind!=='google'&&<button className="btn primary" title={external} onClick={()=>send('personalLogin')}><Lock size={14}/>在个人标签页中登录</button>}
      {!outside&&external&&<button className={'btn'+(kind==='google'?' primary':'')} title={external} onClick={()=>send('externalLogin')}><ExternalLink size={14}/>用系统浏览器登录</button>}
      {!outside&&h.canva==='cn'&&<button className="btn" title="https://www.canva.com/login/" onClick={()=>send('canvaGlobal')}><ExternalLink size={14}/>Canva 国际版</button>}
      {outside&&connect&&<button className="btn primary" onClick={connect}><Monitor size={14}/>Skymouse · 操作屏幕</button>}
      {!popup&&!outside&&(s.personal?
        <button className="btn" onClick={()=>send('dismissLogin')}>完成</button>:
        <button className="btn" title={h.resume?'':tr('请先返回登录后的网页。')} disabled={!h.resume||s.busy} onClick={()=>send('resumeWeb')}>交回 AI</button>)}
    </div>
  </aside>
}

export function Library({s,go,kind,select}) {
  const [query,Q]=useState(''),[rows,R]=useState(null),[sure,C]=useState(false),[max,N]=useState(60)
  const hints=s.library||{},fav=kind==='bookmarks'
  useEffect(()=>{
    let here=true
    go('libraryList',{list:kind}).then(v=>{if(here)R(v||[])})
    return ()=>{here=false}
  },[hints.revision,kind])
  const key=query.trim().normalize('NFKC').toLowerCase()
  const filtered=(rows||[]).filter(e=>(e.title+' '+e.url).normalize('NFKC').toLowerCase().includes(key))
  let prev
  const open=id=>go('libraryOpen',{list:kind,id}).then(ok=>{if(ok)select('')})
  const dates=new Intl.DateTimeFormat(language(),{dateStyle:'medium'})
  const times=new Intl.DateTimeFormat(language(),{timeStyle:'short'})
  return <section className="webLibrary" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();select('')}}}>
    <div className="split"><div className="seg mini">
      <button className={fav?'current':''} onClick={()=>select('bookmarks')}><Bookmark size={14}/>收藏</button>
      <button className={!fav?'current':''} onClick={()=>select('history')}><Clock3 size={14}/>历史</button>
    </div><IconBtn icon={X} label="返回网页" onClick={()=>select('')}/></div>
    <label className="webFilter"><Search size={15}/><input autoFocus type="search" placeholder="搜索标题或网址" aria-label="搜索标题或网址" value={query}
      onChange={e=>{Q(e.target.value);N(60)}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&filtered[0])open(filtered[0].id)}}/></label>
    <small>{tr(hints.notice||(fav?'收藏加密保存在本机，按原会话类型打开。':'个人历史保留 90 天。临时历史在关闭所有临时页后清除。'))}</small>
    {!fav&&<div className="libraryActions">
      <label className="inline"><input type="checkbox" checked={!hints.paused} onChange={e=>go('historyPause',{paused:!e.target.checked})}/>记录历史</label>
      <button className="link" disabled={!rows?.length} onClick={()=>C(!sure)}>清空历史</button>
    </div>}
    {!fav&&sure&&<section className="historyConfirm">
      <span>清空个人和临时历史？收藏和密码会保留。</span>
      <button className="btn" onClick={()=>C(false)}>取消</button>
      <button className="btn primary" onClick={()=>go('historyClear',{confirmed:true}).then(v=>v&&C(false))}>确认清空</button>
    </section>}
    <div className="webRecords">
      {filtered.slice(0,max).map(e=>{
        const day=dates.format(e.time),changed=day!==prev
        prev=day
        const site=new URL(e.url)
        return <div key={e.id}>
          {!fav&&changed&&<b className="webDay">{day}</b>}
          <div className="webRecord">
            <button onClick={()=>open(e.id)} title={e.title+'\n'+e.url} className="openRecord" translate="no">
              <span className="webInitial">{site.hostname.replace(/^www\./,'').charAt(0).toUpperCase()}</span>
              <span className="recordName"><span className="truncate">{e.title}</span>
                <small><span title={tr(e.personal?'个人会话':'临时会话')}>{e.personal?<Lock size={12}/>:<Globe size={12}/>}</span>
                  <bdi className="truncate" dir="ltr">{site.host+site.pathname}</bdi>{!fav&&<time>{times.format(e.time)}</time>}</small>
              </span>
            </button>
            <IconBtn size={15} icon={fav?Star:Trash2} label={tr(fav?'取消收藏':'删除记录')} onClick={()=>go('libraryRemove',{list:kind,id:e.id})}/>
          </div>
        </div>
      })}
      {!filtered.length&&<div className="webEmpty">{fav?<Bookmark size={24}/>:<Clock3 size={24}/>}{tr(!rows?'正在加载':key?'无匹配结果':fav?'点地址栏的星标收藏网页':'暂无浏览记录')}</div>}
      {filtered.length>max&&<button className="btn" onClick={()=>N(max+60)}>显示更多</button>}
    </div>
  </section>
}
