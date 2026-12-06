import {useState} from 'react'
import {tr} from './i18n.mjs'
import {avatars,portrait,defaultAvatar} from './team.mjs'
export function Personal({s,act}){
  const [name,N]=useState(s.persona?.name||''),[bio,B]=useState(s.persona?.bio||'')
  return <div className="profileCard box">
    <h3>个人资料</h3>
    <label>昵称<input value={name} onChange={e=>N(e.target.value)} maxLength={32}/></label>
    <label>偏好与背景<textarea maxLength={1800} value={bio} onChange={e=>B(e.target.value)}/></label>
    <p className="fine">可留空。所有对话从下一轮起会把这些信息发给所选模型，请勿填写敏感资料。</p>
    <button className="btn primary" disabled={name.trim()===(s.persona?.name||'')&&bio.trim()===(s.persona?.bio||'')} onClick={()=>act('persona',{name,bio})}>保存</button>
  </div>
}
export function PetStyle({s,act}){
  const v=s.petStyle||{},[name,N]=useState(v.name||''),avatar=v.avatar??defaultAvatar
  return <details className="petStyle"><summary>名字和头像</summary>
    <div className="faces">{avatars.map((a,i)=><button aria-pressed={avatar===i} className={avatar===i?'chosen':''} title={tr(a)} key={a} onClick={()=>act('petStyle',{name:v.name||'',avatar:i})}><img src={portrait(i)} alt={tr(a)}/></button>)}</div>
    <div className="split"><input maxLength={16} aria-label="昵称" placeholder={tr(avatars[avatar])} value={name} onChange={e=>N(e.target.value)}/>
      <button className="btn" disabled={(v.name||'')===name.trim()} onClick={()=>act('petStyle',{avatar,name})}>保存</button></div>
  </details>
}
export function scrollTitle(e){
  const outer=e.currentTarget.firstElementChild,inner=outer.firstElementChild
  const delta=inner.offsetWidth-outer.clientWidth
  if(delta<=0||matchMedia('(prefers-reduced-motion:reduce)').matches)return
  inner.style.setProperty('--end',-delta+'px')
  inner.style.setProperty('--time',Math.max(1800,delta*27)+'ms')
}
