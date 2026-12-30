import {LocalService} from './local-service.jsx'
import {groupedModels} from './official-models.mjs'
import {OfficialReference,catalogLabel} from './catalog-view.jsx'
import {PetStyle} from './personal.jsx'
import {portrait,avatars,defaultAvatar,leadFor} from './team.mjs'
import {WallShortcut,SurfaceLook} from './wallpapers.jsx'
import {languages,tr} from './i18n.mjs'
import {useState} from 'react'
import {Check, CheckCircle2, ChevronDown, CircleAlert, Sun, Moon, Monitor, RefreshCw, ExternalLink, LockKeyhole, KeyRound, TerminalSquare, ArrowUpRight, ArrowRight, CircleDot, LoaderCircle} from 'lucide-react'
import {Dialog,Logo,I,call,CopyBtn} from './widgets.jsx'
import {providers,displayModel,flashAlias,relayURL} from './providers.mjs'
import {Parallel} from './workspace.jsx'
import {petLabels} from './companion-state.mjs'
export function status(s,id){
  if(id==='local')return s.local.includes(s.models.local)?'本机可用':'检查模型'
  if(!s.saved[id])return '添加密钥'
  if(s.verified[id]===false)return '验证失败'
  return s.verified[id]?'已验证':'已保存'
}

function Service({s,id,sync,close,busy,setBusy,notify}){
  const [model,setModel]=useState(s.models[id]),[secret,setSecret]=useState(''),[msg,setMsg]=useState(null)
  const [confirm,setConfirm]=useState(false)
  const [remember,R]=useState(s.saved[id]!=='session')
  const custom=id==='relay'
  const [url,U]=useState(s.relay||'')
  const [vision,V]=useState({})
  let relay=''
  if(custom)try{relay=relayURL(url)}catch{}
  const vk='relay/'+relay+'#'+model,visionEnabled=(vision[vk]??s.vision?.[vk])===true
  const same=!custom||relay===s.relay
  const stored=same?s.saved[id]:s.relayStates?.[relay]
  const info=same?s.catalog[id]:null,meta=info?.items.find(m=>m.id===model)
  const p=providers[id],can=(!custom||!!relay)&&Boolean(stored||secret.trim())
  const list=(same&&s.cloudLists[id]?.length?s.cloudLists[id]:p.models)
  const groups=groupedModels(s,id,list.map(id=>({id})))
  const options=rows=>rows.map(({id:m})=><option key={m} value={m}>{id==='deepseek'?displayModel(m,info?.items.find(k=>k.id===m))+'  ·  '+m:m}</option>)
  async function process(op){
    setBusy(true);setMsg(null)
    try{
      if(op==='remove'){
        sync(await call('removeKey',{id,relay}))
        setSecret('');setConfirm(false);notify('已清除本机保存的密钥')
      }else{
        const use=op==='use'
        const next=await call('save',{id,model,key:secret,use,remember,relay,vision:visionEnabled})
        setSecret('');sync(next)
        if(use){
          close()
          notify('已选择 '+model+(s.current&&s.provider!==id?' · 已开始新对话':''))
        }else{
          const res=await call('check',{id})
          sync(res)
          if(!model.trim()&&res.cloudLists[id]?.length)setModel(res.cloudLists[id][0])
          const found=!model.trim()||res.cloudLists[id]?.includes(model.trim())
          setMsg({good:true,text:found?'密钥验证通过，模型在账户列表中。':'密钥验证通过。当前名称不在账户列表中，可从下拉列表重新选择。'})
        }
      }
    }catch(e){setMsg({good:false,text:e.message});sync(await call('init'))}
    finally{setBusy(false)}
  }
  return <div className="service">
    <div className="serviceTitle">
      <h3>{p.profile}</h3><span className="tiny"><I icon={LockKeyhole} size={14}/>{p.endpoint}</span>
    </div>
    <>
      {custom&&<>
        <label className="fieldTitle" htmlFor="relayURL">接口地址</label>
        <div className="inputField"><input id="relayURL" list="relayList" placeholder="https://example.com/v1" autoComplete="off" spellCheck={false} value={url}
          onChange={e=>{
            const next=e.target.value.trim()
            try{R(s.relayStates?.[relayURL(next)]!=='session')}catch{}
            U(next);setSecret('');setModel('');setMsg(null);setConfirm(false)
          }}/></div>
        <datalist id="relayList">{s.relays?.map(u=><option key={u} value={u}/>)}</datalist>
        <p className="fine warm">{url&&!relay?'请输入不含密钥的 HTTPS 基础地址。':'中转站可读取发送的内容。请确认地址可信，只使用该站的专用密钥。'}</p>
      </>}
      <div className="fieldTitle"><label htmlFor="key">API 密钥</label>{p.keys&&<button className="link" onClick={()=>call('console',{id})}>管理密钥<I icon={ExternalLink} size={13}/></button>}</div>
      <div className="inputField">
        <I icon={KeyRound} size={16}/>
        <input id="key" type="password" autoComplete="off" spellCheck={false} placeholder={stored?(stored==='session'?'仅本次有效 · 留空保持密钥':'已加密保存 · 留空保持密钥'):'请填写此平台的 API 密钥。'} value={secret} onChange={e=>{setSecret(e.target.value);setMsg(null)}}/>
      </div>
      <div className="subrow"><label className="toggle"><input type="checkbox" checked={remember} onChange={e=>R(e.target.checked)}/>在此账户加密记住</label>
        {stored&&(confirm?<span className="inline"><button className="link" onClick={()=>setConfirm(false)}>取消</button><button disabled={busy} className="link danger" onClick={()=>process('remove')}>确认清除</button></span>:<button className="link" onClick={()=>setConfirm(true)}>清除</button>)}</div>
        {!remember&&<p className="fine warm">应用后仅本次有效，退出即忘记此密钥，已保存的副本会清除。</p>}
    </>
    <div className="fieldTitle"><label htmlFor="model">模型名称</label>
    </div>
    <div className="inputField modelInput">
      <input id="model" value={model} autoComplete="off" spellCheck={false} onChange={e=>{setMsg(null);setModel(e.target.value)}}/>
      <span className="selectArrow"><I icon={ChevronDown} size={16}/><select aria-label="从列表选择模型" value={list.includes(model)?model:''} onChange={e=>{setMsg(null);setModel(e.target.value)}}>
        <option value="" disabled>{list.length?'选择模型':'请先刷新列表'}</option>
        {groups.map(g=>g.section?<optgroup key={g.section} label={catalogLabel(g.section)}>{options(g.items)}</optgroup>:options(g.items))}
      </select></span>
    </div>
    {custom&&<label className="toggle"><input type="checkbox" checked={visionEnabled} onChange={e=>V({...vision,[vk]:e.target.checked})}/>此模型支持图片</label>}
    <OfficialReference {...{id,model,info,meta}}/>
    <p className="fine">{p.protocol?p.protocol+' · '+tr('若目录不可用，可手填模型名称。'):id==='openai'?'使用 OpenAI Responses。账户列表不保证每个模型都支持工具或所有思考档位。':displayModel(model,meta)+(model==='deepseek-flash'||flashAlias(model)?' · deepseek-v4-flash 是旧名称，官方使用 deepseek-flash。':' · 通过 DeepSeek 官方兼容接口调用。')}</p>
    {info?.time&&<div className="subrow"><span>{info.error?'上次成功更新':'模型目录已更新'} · {new Date(info.time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</span>
      <span>{info.items.length} 个候选模型</span></div>}
    {!msg&&info?.error&&<p className="fine danger">{info.error}</p>}
    {!info?.error&&!meta&&info?.items.length>0&&<p className="fine warm">此名称不在最新账户目录中，可从右侧下拉列表重新选择。</p>}
    {msg&&<div role="status" className={'notice '+(msg.good?'ok':'bad')}><I icon={msg.good?CheckCircle2:CircleAlert} size={16}/>{msg.text}</div>}
    <div className="actionrow">
      <span className="minor">云端请求按服务商规则计费</span>
      <button className="btn" onClick={()=>process('test')} disabled={busy||!can}>{busy?<I icon={LoaderCircle} className="spin" size={15}/>:null}{secret.trim()?'保存并验证':'验证并刷新'}</button>
      <button className="btn primary" disabled={busy||!can||!model.trim()} onClick={()=>process('use')}>{secret.trim()?'保存并使用':'使用此模型'}</button>
    </div>
  </div>
}

export function Connections({s,initial,close,sync,notify}){
  const [id,setId]=useState(initial||s.provider),[busy,setBusy]=useState(false)
  return <Dialog title="模型连接" close={close} styleName="settings connections">
    <p className="intro">切换服务商会新建对话，历史内容留在原对话中。</p>
    <div className="tabs vendors">
      {Object.keys(providers).map(k=><button key={k} disabled={busy} aria-selected={id===k} role="tab" className={'providerTab '+(k===id?'current':'')} onClick={()=>setId(k)}>
        <Logo id={k} large/><span><b>{providers[k].title}</b><small>{status(s,k)}</small></span>{k===s.provider&&<I icon={Check} size={14}/>}
      </button>)}
    </div>
    {id==='local'?<LocalService {...{s,close,sync,busy,setBusy}}/>:<Service key={id} {...{s,id,close,sync,notify,busy,setBusy}}/>}
  </Dialog>
}

function LeadStyle({s,act}){
  const v=leadFor(s),[name,N]=useState(v.name)
  const save=(avatar=v.avatar)=>act('lead',{name:name.trim()||v.name,avatar})
  return <details className="petStyle"><summary>主 Agent 的名字和头像</summary>
    <div className="faces">{avatars.map((a,i)=><button aria-pressed={v.avatar===i} className={v.avatar===i?'chosen':''} title={tr(a)} key={a} onClick={()=>save(i)}><img src={portrait(i)} alt={tr(a)}/></button>)}</div>
    <div className="split"><input maxLength={16} aria-label="主 Agent 名字" placeholder={v.name} value={name} onChange={e=>N(e.target.value)}/>
      <button className="btn" disabled={!name.trim()||name.trim()===v.name} onClick={()=>save()}>保存</button></div>
    <p className="fine">这个名字用于聊天、桌宠和模型身份。回答「你是谁」时会以此为准。</p>
  </details>
}
export function Preferences({s,tabTo,close,theme,connect,notify,act}){
  const [busy,setBusy]=useState(false)
  return <>
    <div className="lineChoice"><b>界面语言</b><select aria-label="界面语言" value={s.language||'zh-CN'} onChange={e=>act('language',{id:e.target.value})}>
      {languages.map(([id,native])=><option lang={id} key={id} value={id}>{native}</option>)}
    </select></div>
    <p className="fine">切换后立即生效。已加载的代码编辑器菜单将在重启后切换。保留聊天原文。</p>
    <label className="toggle"><input type="checkbox" checked={s.skillTips!==false} onChange={e=>act('skillTips',{value:e.target.checked})}/>根据草稿推荐本机技能</label>
    <div className="fieldTitle">外观</div>
    <div className="seg">{[['light','浅色',Sun],['dark','深色',Moon],['system','跟随系统',Monitor]].map(([key,label,icon])=><button key={key} className={s.theme===key?'current':''} onClick={()=>theme(key)}><I icon={icon} size={16}/>{label}</button>)}</div>
    <div className="fieldTitle">主题与视觉产出</div>
    <div className="seg">{[['red','红白'],['gold','金白']].map(([value,label])=><button key={value} className={value===(s.palette||'red')?'current':''} onClick={()=>act('palette',{value})}><i className={'swatch '+value}/>{label}</button>)}</div>
    <p className="fine">新任务的主 Agent 和子 Agent 会参考所选配色。未指定颜色时默认红白，明确要求和项目规范优先。</p>
    <SurfaceLook s={s} act={act}/>
    <WallShortcut s={s} onClick={()=>tabTo('wall')}/>
    <div className="fieldTitle">主 Agent</div>
    <div className="box">
      <div className="split"><span className="inline"><img width="32" height="32" alt="" src={portrait(leadFor(s).avatar)}/><b>{leadFor(s).name}</b></span></div>
      <LeadStyle s={s} act={act}/>
      <p className="fine">默认名字是小红。改名后从下一轮起生效，旧对话里的历史自称不会改变。</p>
    </div>
    <div className="fieldTitle">桌宠</div>
    <div className="box">
      <div className="split">
        <span className="inline"><img width="32" height="32" alt="" src={portrait(s.petStyle?.avatar)}/><b>{s.petStyle?.name||tr(avatars[s.petStyle?.avatar??defaultAvatar])}</b></span>
        <label className="toggle"><input type="checkbox" checked={s.pet.enabled} onChange={e=>act('pet',{enabled:e.target.checked})}/>显示桌宠</label>
      </div>
      <p className="fine">单击打开快捷对话，拖动可挪位置。主窗口顶部的猫爪也能打开对话。</p>
      <PetStyle s={s} act={act}/>
      {s.pet.enabled&&<>
        <hr/>
        <div className="split"><div className="inline">大小
          <div className="seg sizeSeg">{Object.entries(petLabels).map(([size,name])=><button key={size} className={s.pet.size===size?'current':''} onClick={()=>act('pet',{size})}>{name}</button>)}</div>
        </div><button className="link" onClick={()=>act('pet',{reset:true})}>还原位置</button></div>
        <label className="toggle petToggle"><input type="checkbox" checked={s.pet.top} onChange={e=>act('pet',{top:e.target.checked})}/>桌宠和快捷对话置顶</label>
        <label className="toggle petToggle"><input type="checkbox" checked={s.pet.preview} onChange={e=>act('pet',{preview:e.target.checked})}/>在桌面气泡预览任务名称和回复</label>
      </>}
      <label className="toggle petToggle"><input type="checkbox" checked={s.pet.stay} onChange={e=>act('pet',{stay:e.target.checked})}/>关闭窗口后保留托盘和后台任务</label>
      <p className="fine">右键桌宠或托盘图标可打开或退出 TechCode。主窗口也支持 Ctrl + Q。</p>
    </div>
    <div className="fieldTitle">{tr('表达方式')}</div>
    <div className="box">
      <label className="toggle"><input type="checkbox" checked={s.plainLanguage!==false} onChange={e=>act('expression',{enabled:e.target.checked})}/>{tr('说人话')}</label>
      <p className="fine">{tr('从下一轮起，简明说明进展和待核对项。无需额外请求。可在项目设置中选择语气。')}</p>
    </div>
    <div className="fieldTitle">任务和模型</div>
    <div className="box">
      <Parallel s={s} act={act}/>
      <hr/>
      <label className="toggle"><input type="checkbox" checked={s.autoTitles!==false} onChange={e=>act('autoTitles',{value:e.target.checked})}/>自动命名对话和项目</label>
      <p className="fine">根据第一条消息，用本轮模型为新对话和未命名的项目起标题。会额外使用少量 Token，云端按用量计费。手动命名或右键重命名后，AI 不会再改名。项目路径保持不变。</p>
      <hr/>
      <label className="toggle"><input type="checkbox" checked={s.autoModels} onChange={e=>act('auto',{value:e.target.checked})}/>自动更新云端模型目录</label>
      <p className="fine"><b>离线历史审阅</b> {' · '}完全退出后，使用 --offline-history 启动。只读历史，不连接模型，不执行定时任务。</p>
      <p className="fine">每周核对已配置账户，错过后下次启动补查。失败会保留列表并重试。可随时手动刷新，不会切换当前模型。</p>
    </div>
    <div className="fieldTitle">运行环境</div>
    <div className="box">
      <div className="split"><b className="inline"><I icon={TerminalSquare}/>TechCode 框架 {s.engine||'未就绪'}</b>
      <button className="link" disabled={busy} onClick={async()=>{setBusy(true);try{await call('refresh');notify('已刷新运行环境')}finally{setBusy(false)}}}><I icon={RefreshCw} size={15} className={busy?'spin':''}/>重新检查</button></div>
      <code className="wrap muted">{s.enginePath}</code>
      {!s.gitBash&&<p className="fine">未检测到 Git Bash，已停用命令工具。</p>}
      <hr/>
      <div className="split"><span className="inline"><Logo id={s.provider}/>{s.models[s.provider]}</span>
      <button className="link" onClick={()=>connect(s.provider)}>模型连接<I icon={ArrowUpRight} size={15}/></button></div>
    </div>
    <div className="fieldTitle">数据与权限</div>
    <div className="box">
      <p>未选文件夹时使用默认项目。手动切换后，下次启动会记住你的选择。</p>
      <div className="subrow wrap"><code>{s.defaultProject}</code><CopyBtn text={s.defaultProject}/></div>
      <hr/>
      <p>对话和工具记录保存在本机。使用云端模型时，当前对话和工具读取的内容会发往所选服务商。</p>
      <div className="subrow wrap"><code>{s.dir}</code><CopyBtn text={s.dir}/></div>
      <hr/>
      <p>插件和技能需手动引用。已批准的命令和插件可访问项目外的文件和网络。程序不会自动上传到 GitHub。</p>
    </div>
    <p className="fine foot">TechCode {s.version} · {s.os} · {languages.find(([id])=>id===(s.language||"zh-CN"))?.[1]}</p>
  </>
}
