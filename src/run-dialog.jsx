import {useState,useEffect} from 'react'
import {FolderOpen,Terminal,Settings2,MessageCircleCode} from 'lucide-react'
import {tr} from './i18n.mjs'
import {Dialog} from './widgets.jsx'

export function RunDialog({project,name,mode,act,close,locked,onRun,onPick,diagnose}){
  const [info,I]=useState(),[choice,C]=useState(-1),[cmd,U]=useState(''),[tool,T]=useState('')
  const list=info?.targets[mode]||[],row=list[choice],matches=!!row&&row.command===cmd
  function load(data){
    I(data)
    if(!data)return
    const rows=data.targets[mode],direct=name&&rows[0]&&!rows[0].source,index=rows.findIndex(v=>!v.tool||v.executable),at=direct?0:index>=0?index:rows.length?0:-1
    C(at);U(rows[at]?.command||'');T(rows[at]?.tool||'python')
  }
  useEffect(()=>{
    let active=true
    act('runSetup',{project,name}).then(data=>{if(active)load(data)})
    return ()=>{active=false}
  },[project,name,mode])
  const tools=info?.tools||{},env=tools[tool]||[],manual=env[0]?.source==='TechCode'
  async function select(file,pick=false,id=tool){
    const data=await act('runtime',{project,name,tool:id,file,pick})
    if(data){load(data);T(tool)}
  }
  const ask=()=>diagnose(tr('请检查当前项目的运行入口、解释器及缺少的依赖，给出配置和验证步骤。安装或修改前请先等我确认。')+'\n'+tr('运行环境')+' · '+Object.entries(tools).map(([id,choices])=>id+' '+(choices.length?'✓':tr('未检测到'))).join(' / '))
  return <Dialog title={mode==='build'?'编译或检查':'运行文件或项目'} close={close} styleName="runDialog">
    <div className="runBody">
      <div className="runRoot"><div><small>工作目录</small><code>{project}</code></div>
        <button className="btn" onClick={onPick}><FolderOpen size={15}/>打开文件</button></div>
      {info?.missing&&<p className="warm">文件已移动。</p>}
      <label className="runField"><b>运行目标</b><select value={choice} onChange={e=>{
        const index=+e.target.value
        C(index);U(list[index]?.command||'');T(list[index]?.tool||tool)
      }}>
        {!list.length&&<option value={-1}>{!info?'正在读取…':'未找到运行目标'}</option>}
        {list.map((v,i)=><option value={i} key={i}>{v.label}{v.source?' · '+v.source:''}</option>)}
      </select></label>
      {!list.length&&info&&<p className="fine">打开源文件、选择其他文件夹，或手动输入命令。</p>}
      <details className="runTools" open={row?.tool&&!row.executable||undefined}><summary><Settings2 size={15}/>{tr('运行环境')}{row?.executable&&<code>{row.executable}</code>}</summary>
        <div className="runToolRows">
          <select aria-label="工具链" value={tool} onChange={e=>T(e.target.value)}>
            {Object.keys(tools).map(id=><option key={id}>{id}</option>)}
          </select>
          <select aria-label="解释器路径" value={manual?env[0].file:''} onChange={e=>select(e.target.value)}>
            <option value="">{tr('自动')} · {env[0]?.file||tr('未检测到')}</option>
            {env.map(e=><option key={e.file} value={e.file}>{e.source} · {e.file}</option>)}
          </select>
          <button className="btn" onClick={()=>select('',true)}>选择可执行文件</button>
        </div>
        <label className="runField">交互终端<select aria-label="交互终端" value={info?.shell||''} onChange={e=>select(e.target.value,false,'shell')}>
          <option value="">{tr('默认')}</option>
          {info?.terminals.map(t=><option key={t.file} value={t.file}>{t.name} · {t.file}</option>)}
        </select></label>
        <p className="fine">终端设置用于新建的交互会话。运行命令使用系统默认终端。</p>
        <p className="fine">读取受支持的 VS Code 设置、启动配置和任务。不会导入环境变量，也不会自动安装依赖。</p>
      </details>
      {matches&&row.tool&&!row.executable&&<p className="warm">{tr('未检测到')} · {row.tool}</p>}
      <label className="runField"><b>执行命令</b>
        {info&&<textarea className="cmdText" aria-label="执行命令" maxLength={1900} value={cmd} onChange={e=>U(e.target.value)}/>}</label>
      <p className="fine">以当前账户运行。请先核对命令、项目脚本和工具来源。</p>
    </div>
    <div className="runFooter"><button className="btn" disabled={locked} onClick={ask}><MessageCircleCode size={15}/>请 Agent 检查环境</button>
      <span className="spacer"/><button className="btn" onClick={close}>取消</button>
      <button disabled={!cmd.trim()||matches&&row.tool&&!row.executable} className="btn primary"
        onClick={()=>onRun(cmd.trim(),matches?{name,mode}:undefined)}><Terminal size={15}/>在终端执行</button>
    </div>
  </Dialog>
}
