import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,Check,ChevronRight,Eye,ExternalLink,RotateCcw,ShieldCheck,Sparkles} from 'lucide-react'
import {call,Dialog} from './widgets.jsx'
import {tr} from './i18n.mjs'
import {cases,options,occurrence} from './repair-options.mjs'
import {LogicDialog} from './logic-dialog.jsx'
import './repair.css'

const selectors={titles:'.sidebar .convo .scrollTitle',code:'.history .markdown pre',tables:'.history .markdown table'}
function layout(kind){
  const nodes=selectors[kind]?[...document.querySelectorAll(selectors[kind])].slice(-80):[]
  return {narrow:window.innerWidth<1050,overflow:nodes.some(n=>n.clientWidth>0&&n.scrollWidth>n.clientWidth+2)}
}
const sample='TechCode · '+Array(5).fill('2026 / TechCode').join(' · ')
function Example({kind,id}){
  const long='TechCode'.repeat(7)
  return <div className={'repairSample demo-'+kind} data-preview={id||''} translate="no" aria-hidden="true">
    {kind==='titles'?<div className="scrollTitle truncate"><span>{sample}</span></div>:
      <div className="markdown">{kind==='code'?<><p><code>{long}</code></p><pre><code>{'const title = "'+long+'"'}</code></pre></>:
        kind==='tables'?<table><tbody><tr><th>TechCode</th><th>Agent</th></tr><tr><td>{long}</td><td>Agent</td></tr></tbody></table>:
        <><p>TechCode</p><p>2026 / Agent</p></>}</div>}
  </div>
}
export function RepairDialog({s,act,close,back,mode}){
  const [page,P]=useState(mode==='repair'?'logic':mode),[kind,K]=useState('titles'),[frequency,F]=useState('sometimes')
  const [plan,S]=useState(null),[busy,B]=useState(false),[message,M]=useState(''),[direct,D]=useState(false),[cli,C]=useState(false),[detail,DL]=useState('')
  const serial=useRef(0),fix=page==='repair',item=cases[kind],ids=s.repairView?.ids||[]
  const active=item.variants.find(id=>ids.includes(id))
  const reset=()=>{serial.current++;B(false);S(null);M('');call('repairCancel').catch(()=>{})}
  useEffect(()=>{
    call('repairCaps').then(v=>C(v?.cli===true)).catch(()=>{})
    return ()=>{serial.current++;call('repairCancel').catch(()=>{})}
  },[])
  function change(next){reset();P(next);if(next==='repair'&&!item.variants.length)K('titles')}
  async function run(op,data){
    const n=++serial.current;B(true);S(null);M('')
    try{
      const result=await (['repairApply','repairRevoke'].includes(op)?act:call)(op,data)
      if(n!==serial.current||!result)return
      if(result.nonce)S(result)
      if(op==='repairApply')M(tr('已应用'))
      if(op==='repairRevoke')M(tr('已撤销'))
      if(op==='issueSubmit')M(result.draft?tr('已打开草稿，请在 GitHub 上提交。'):'Zeruik/TechCode #'+result.number)
    }catch(e){if(n===serial.current)M(tr(e.message))}
    finally{if(n===serial.current)B(false)}
  }
  const approve=op=>run(op,{nonce:plan.nonce,confirmed:true})
  const select=(id,ai=false)=>run('repairPreview',{kind,id,ai,...layout(kind)})
  return <Dialog title={tr('快速修复与反馈')} close={close} styleName="repairDesk">
    <div className="split repairTabs">
      <div className="seg mini">
        <button disabled={busy} className={page==='logic'?'current':''} onClick={()=>change('logic')}>代码修复</button>
        <button disabled={busy} className={fix?'current':''} onClick={()=>change('repair')}>显示调整</button>
        <button disabled={busy} className={page==='report'?'current':''} onClick={()=>change('report')}>反馈问题</button>
      </div>
      <button className="inline link" onClick={back}><ArrowLeft size={15}/>返回</button>
    </div>
    {page==='logic'?<LogicDialog s={s} act={act}/>:<>
    <div className="repairBody">
      <aside className="repairNote"><ShieldCheck size={18}/><span>{tr(fix?
        '仅调整本版的显示方式，可撤销。不会修改程序、权限、项目或升级流程。':
        '公开反馈仅含版本、系统、问题类型和出现频率。不会附带聊天、路径、日志或账号凭据。')}</span></aside>
      {fix&&s.repairView?.expired&&<small>旧版修复已停用。</small>}
      <label className="repairField"><b>问题类型</b><select value={kind} disabled={busy} onChange={e=>{reset();K(e.target.value)}}>
        {Object.entries(cases).filter(([,v])=>!fix||v.variants.length).map(([key,v])=><option key={key} value={key}>{tr(v.label)}</option>)}
      </select></label>
      {fix?<>
        <div className="repairChoices">{item.variants.map(id=><button key={id} disabled={busy} onClick={()=>select(id)}
          aria-pressed={id===(plan?.id||active)} className="btn">
          {active===id?<Check size={16}/>:<Eye size={16}/>} {tr(options[id])}</button>)}</div>
        <div className="inline repairModel">
          <button className="link inline" disabled={!s.repairView?.ai||busy} onClick={()=>select(undefined,true)}><Sparkles size={16}/>请模型推荐</button>
          <small>{s.repairView?.ai?tr(s.repairView.ai.name):tr('请在设置中选择已连接的模型，或手动选择修复方案。')}</small>
        </div>
        <p className="fine">模型只收到问题类型和布局标记，只能推荐内置方案。</p>
        <div className="repairExamples">
          <section><b>当前</b><Example kind={kind} id={active}/></section>
          <section><b>{tr('预览')}{plan&&' · '+tr(options[plan.id])}</b>
            {plan?<Example kind={kind} id={plan.id}/>:<div className="repairSample emptyHelp">选择方案查看预览</div>}
          </section>
        </div>
      </>:<>
        <label className="repairField"><b>出现频率</b><select value={frequency} disabled={busy} onChange={e=>{reset();F(e.target.value)}}>
          {Object.entries(occurrence).map(([key,text])=><option key={key} value={key}>{tr(text)}</option>)}
        </select></label>
        <label className="repairField"><b>补充说明</b>
          <textarea className="issueDetail" maxLength={2000} rows={3} value={detail} disabled={busy}
            placeholder="可选。说明你遇到的具体情况；请勿填写隐私或密钥。"
            onChange={e=>{reset();DL(e.target.value)}}/>
        </label>
        <p className="fine">补充说明会原样出现在公开的 GitHub 问题中。</p>
        {cli&&<label className="toggle"><input type="checkbox" disabled={busy} checked={direct} onChange={e=>{reset();D(e.target.checked)}}/>通过 GitHub CLI 提交</label>}
        <p className="fine">{tr(direct?'预览时会向 GitHub 查询当前登录账号。':'将在浏览器中打开预填草稿，由你提交。')}</p>
        {plan&&<div className="issueCard" translate="no">
          <small>Zeruik/TechCode{plan.login?' · @'+plan.login:''}</small>
          <b>{plan.title}</b><pre>{plan.body}</pre>
        </div>}
      </>}
    </div>
    <div className="repairFooter">
      <span role="status">{message||busy&&tr('请稍候…')}</span>
      {fix?<>{active&&<button className="btn inline" disabled={busy} onClick={()=>run('repairRevoke',{kind})}><RotateCcw size={15}/>撤销</button>}
        <button className="btn" disabled={busy} onClick={()=>change('report')}>反馈问题</button>
        <button className="btn primary" disabled={busy||!plan||plan.id===active} onClick={()=>approve('repairApply')}>应用到本机</button></>:
        plan?<button className="btn primary inline" disabled={busy} onClick={()=>approve('issueSubmit')}><ExternalLink size={15}/>{tr(direct?'确认公开提交':'打开 GitHub 草稿')}</button>:
        <button className="btn primary inline" disabled={busy} onClick={()=>run('issuePreview',{kind,frequency,direct,detail})}>预览公开反馈<ChevronRight size={16}/></button>}
    </div>
    </>}
  </Dialog>
}
