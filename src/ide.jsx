import {scope as desktopScope} from './companion-state.mjs'
import {logic} from './logic-runtime.mjs'
import {tr} from './i18n.mjs'
import {useRef,useState,useEffect,useLayoutEffect} from 'react'
import {CodeView} from './code-view.jsx'
import {Web,Split} from './browser.jsx'
import {newShell,Console,terminalPool} from './tty.jsx'
import '../node_modules/@vscode/codicons/dist/codicon.css'
import {Files,Folder,ChevronRight,ChevronDown,CodeXml,Blocks,ExternalLink,FolderOpen,FileCode2,X,Plus,Save,RotateCw,Paperclip,Search,ArrowUpRight,FolderTree,WrapText,Braces} from 'lucide-react'
import {IconBtn,call,Dialog,basename,projectName} from './widgets.jsx'
import {RunDialog,AssistRun} from './run-dialog.jsx'
import {CodeExtensions} from './editor-market.jsx'
const openTitleMenu=node=>{if(node&&!node.matches(':popover-open'))node.showPopover()}
function MicrosoftExtensions({info,close,act,project,refresh}){
  const [q,Q]=useState(''),v=q.trim(),search=v.toLowerCase()
  const rows=info.extensions.filter(e=>(e.id+' '+e.name).toLowerCase().includes(search))
  const open=id=>act('openCode',{project,id})
  return <>
    <div className="split"><b>{info.exe?'已找到 VS Code '+info.version:'未找到 VS Code'}</b>
      <IconBtn label="重新检测 VS Code" icon={RotateCw} onClick={refresh}/></div>
    {info.exe&&<div className="pathLine">{info.exe}</div>}
    <p className="fine">内置编辑器沿用缩进、字号和换行偏好。扩展、调试器和语言服务在本机 VS Code 中运行。可搜索微软市场，在扩展详情页右上角点击「在 VS Code 打开」。</p>
    <form className="extSearch" onSubmit={e=>{e.preventDefault();close();act('market',{q:v})}}>
      <div className="inputField"><Search size={16}/><input aria-label="搜索 VS Code 扩展" placeholder="名称或 publisher.extension" value={q} onChange={e=>Q(e.target.value)} autoFocus maxLength={160}/></div>
      <button className="btn">搜索市场 <ArrowUpRight size={15}/></button>
    </form>
    {info.exe&&/^[\w-]+\.[\w-]+$/.test(v)&&<button className="btn" onClick={()=>open(v)}>在 VS Code 中查看该 ID</button>}
    <div className="sectionTop"><h3>本机已安装</h3><small>{rows.length} / {info.extensions.length}</small></div>
    <div className="codePlugins">{rows.map(r=><button key={r.id} title={r.id} disabled={!info.exe} onClick={()=>open(r.id)}>
      <Blocks size={17}/><span><b className="truncate">{r.name}</b><small>{r.id}</small></span><small>{r.version}</small><ArrowUpRight size={15}/></button>)}
      {!rows.length&&<p className="fine">没有匹配的本机扩展。</p>}</div>
  </>
}
function Tree({project,folder='',open,active,reload,depth=0}){
  const [s,S]=useState(),[dirs,D]=useState({})
  useEffect(()=>{
    let alive=true
    call('list',{project,name:folder}).then(v=>alive&&S(v)).catch(e=>alive&&S({error:e.message}))
    return ()=>{alive=false}
  },[project,folder,reload])
  return <div className="codeTree">
    {s?.items?.map(o=><div key={o.path}>
      <button className={active===o.path?'sel':''} title={o.path} onClick={()=>o.dir?D({...dirs,[o.name]:!dirs[o.name]}):open(o.path)}>
        {o.dir?<>{dirs[o.name]?<ChevronDown size={13}/>:<ChevronRight size={13}/>}<Folder size={15}/></>:<FileIcon name={o.name}/>}
        <span className="truncate">{o.name}</span>
      </button>
      {o.dir&&dirs[o.name]&&depth<32&&<Tree folder={o.path} depth={depth+1} {...{project,open,active,reload}}/>}
    </div>)}
    <small>{s?.error||(!s?'正在读取…':s.more?'显示前 300 项':!s.items.length?'目录为空':'')}</small>
  </div>
}

const buffers=new Map()
function Glyph({name}){return <i aria-hidden className={'codicon codicon-'+name}/>}
function Btn({icon,label,onClick,selected,disabled}){
  return <button className={'ideBtn '+(selected?'sel':'')} aria-label={label} title={label} onClick={onClick} disabled={disabled}><Glyph name={icon}/></button>
}
function FileIcon({name}){
  const ext=name.split('.').pop().toLowerCase()
  const [value,color]=({js:['JS','#dcb734'],mjs:['JS','#dcb734'],ts:['TS','#519aba'],tsx:['✩','#519aba'],jsx:['✩','#dcb734'],py:['py','#4c9eda'],cpp:['C⁺','#519aba'],c:['C','#519aba'],md:['M↓','#579ecb'],css:['#','#5b9caf'],html:['<>','#dc744d'],json:['{}','#acc147'],rs:['R','#db7b66']})[ext]||[]
  return <span className="fileIcon" style={{color}}>{value||<Glyph name="file-text"/>}</span>
}
function Results({project,q,content=false,open,sel=0,palette}){
  const [list,L]=useState([])
  useEffect(()=>{
    let alive=true;L([])
    const timer=setTimeout(()=>call('searchFiles',{project,q,content}).then(v=>alive&&L(v)).catch(()=>{}),165)
    return ()=>{alive=false;clearTimeout(timer)}
  },[q,project,content])
  return <>{list.map((r,i)=><button key={i} className={palette&&i===sel?'focus':''} onClick={()=>open(r.name,false,false,r.line)}>
    <FileIcon name={r.name}/><span className="truncate">{r.name}{content&&<small className="truncate">{r.line}　{r.text}</small>}</span></button>)}{!list.length&&<div className="quiet">{q?'无匹配结果':content?'搜索当前项目的文本':'输入文件名'}</div>}</>
}
function Picker({commands,project,open,mode,close}){
  const [q,Q]=useState(mode==='cmd'?'>':''),[sel,S]=useState(0),list=useRef()
  const cmd=q.startsWith('>')
  function key(e){
    if(e.nativeEvent.isComposing)return
    const items=list.current.querySelectorAll('button')
    if(!items.length)return
    if(e.key==='Enter'){e.preventDefault();items[sel]?.click()}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const next=(sel+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;S(next);items[next].scrollIntoView({block:'nearest'})}
  }
  return <div className="scrim quickPick" onMouseDown={e=>e.target===e.currentTarget&&close()}>
    <section role="dialog" aria-label="快速打开" className="palette">
      <input autoFocus value={q} onChange={e=>{Q(e.target.value);S(0)}} placeholder="按名称搜索文件，输入 > 查找命令" onKeyDown={key}/>
      <div className="results" ref={list}>{cmd?Object.entries(commands).flatMap(([label,opts])=>opts.map(([name,go,hint])=>[tr(label)+' · '+tr(name),go,hint])).filter(([name])=>logic('commands',name,q.slice(1).trim())).map(([name,go,hint],i)=><button key={name} className={sel===i?'focus':''} onClick={()=>{close();go()}}>{name}<kbd>{hint}</kbd></button>):<Results {...{project,q,sel,open,palette:true}}/>}</div>
    </section>
  </div>
}
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
function width(key,def){
  const [n,N]=useState(+localStorage['ide.'+key]||def)
  return [n,v=>{localStorage['ide.'+key]=v;N(v)}]
}
const fmt=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})
export function Editor({s,project,activeTab,picked,diagnose,add,act,notify,dirty,locked,agent,agentPanel,agentButton,showCode,pane,showPane,webAlive,peek,docPane,projectMenu,modal:dialog}){
  if(!buffers.has(project))buffers.set(project,{tabs:[],index:0})
  const term=terminalPool(project)
  const b=buffers.get(project),f=b.tabs[b.index],ctrl=useRef(),outer=useRef()
  const [info,I]=useState({tabSize:4,spaces:true,fontSize:14,extensions:[]}),[modal,M]=useState(''),[,N]=useState(0)
  const [bar,B]=useState(null),[side,T]=useState(window.innerWidth>970||!f?'资源管理器':''),[reload,R]=useState(0),[wrap,W]=useState(null)
  const [system,Skin]=useState(()=>matchMedia('(prefers-color-scheme: dark)').matches)
  const theme=s.theme==='system'?(system?'dark':'light'):s.theme
  const H=theme=>act('theme',{theme})
  useLayoutEffect(()=>{
    const media=matchMedia('(prefers-color-scheme: dark)'),sync=()=>Skin(media.matches)
    sync();media.addEventListener('change',sync)
    return ()=>media.removeEventListener('change',sync)
  },[])
  const [bottom,O]=useState(b.bottom||''),[status,A]=useState({})
  const [explorer,E]=width('explorer',232),[right,G]=width('right',362),[height,Z]=width('height',216)
  const [q,Q]=useState(''),[rows,Y]=useState([]),[rev,V]=useState(null),[fold,F]=useState(false)
  const [shareTab,Share]=useState(()=>localStorage['ide.shareTab']!=='off')
  useLayoutEffect(()=>{
    activeTab.current=!rev&&shareTab&&f?{project,name:f.name,dirty:!!f.dirty}:{project}
    return ()=>{activeTab.current=null}
  },[project,shareTab,rev,f,f?.dirty])
  const narrow=()=>innerWidth<970
  const redraw=()=>N(i=>i+1)
  const refresh=()=>act('codeInfo').then(v=>v&&I(v))
  const close=()=>{M('');B(null)}
  const panel=t=>{b.bottom=t;O(t)}
  const changes=()=>T('更改记录')
  const select=i=>{b.index=i;V(null);redraw()}
  function change(){
    const files=[...buffers.entries()].flatMap(([root,{tabs}])=>tabs.filter(t=>t.dirty).map(t=>[root,t.name]))
    dirty(files.length);call('editDirty',{count:files.length,files});redraw()
  }
  const allowed=async f=>!f?.dirty||await act('discard')
  async function open(name,create=false,force=false,line){
    if(!create&&!/\.(?:md|csv|tsv)$/i.test(name)&&peek(name)){close();return}
    const same=(a,b)=>s.os==='Windows'?a.toLowerCase()===b.toLowerCase():a===b
    const existing=b.tabs.findIndex(t=>same(t.name,name))
    if(existing>=0&&!force){
      if(line&&f===b.tabs[existing]&&ctrl.current){ctrl.current.setPosition({lineNumber:line,column:1});ctrl.current.revealLineInCenter(line)}
      else b.tabs[existing].targetLine=line
      select(existing);close();if(narrow())T('');return
    }
    if(force&&!await allowed(f))return
    const v=await act('editOpen',{project,name,create})
    if(!v)return
    const i=b.tabs.findIndex(t=>same(t.name,v.name))
    const ix=i>=0?i:b.tabs.length
    if(i<0||force){
      if(force&&b.tabs[ix]?.model){const old=b.tabs[ix].model;setTimeout(()=>old.dispose(),80)}
      b.tabs[ix]={...v,original:v.content,eol:v.content.includes('\r\n')?'\r\n':'\n',dirty:create,targetLine:line}
    }
    select(ix);change();close();if(narrow())T('')
  }
  useEffect(()=>{
    const next=picked.current
    if(next?.project===project){picked.current=null;open(next.name)}
  },[project,s.openFile,s])
  async function save(){
    if(!f?.dirty||rev)return true
    const content=f.content
    const v=await act('editSave',{project,name:f.name,hash:f.hash,content})
    if(v){f.original=content;f.hash=v.hash;f.dirty=f.content!==content;change();R(v=>v+1);notify('已保存 '+f.name);return !f.dirty}
  }
  async function remove(i){
    if(!await allowed(b.tabs[i]))return
    const [tab]=b.tabs.splice(i,1)
    if(i<=b.index)b.index=Math.max(0,b.index-1)
    change()
    if(tab.model)setTimeout(()=>tab.model.dispose(),80)
  }
  const tty=(command='',target)=>{
    if(term.shells.length>=8)return notify('请先结束一个终端')
    term.shell=term.shells.length;term.shells.push(newShell(project,command,target));panel('终端');redraw()
  }
  const terminal=()=>term.shells.length?panel('终端'):tty()
  const [runName,setRunName]=useState('')
  const launch=async(mode,file=f?.name||'')=>{
    if(rev){notify('请先退出对比，打开要运行的文件。');return}
    if(b.tabs.some(tab=>tab.name===file&&tab.dirty)){notify('请先保存当前文件，再运行或编译。');return}
    setRunName(file)
    M(mode)
  }
  useEffect(()=>{refresh()},[project])
  useLayoutEffect(()=>{
    outer.current.parentElement.dataset.skin=theme
    call('skin',{theme})
  },[theme])
  useLayoutEffect(()=>{
    const host=outer.current.parentElement
    return ()=>{delete host.dataset.skin;call('skin',{theme:''})}
  },[])
  useEffect(()=>window.desktop.listen(e=>{
    if(e.type==='file-saved'&&e.project===project)R(n=>n+1)
    if(e.type==='timeline-error')notify('文件已写入，但更改记录保存失败。')
  }),[project])
  useEffect(()=>{if(side==='更改记录')act('timeline',{project}).then(v=>v&&Y(v))},[project,reload,side])
  // Refresh untouched tabs after agent writes. Unsaved buffers always keep their conflict guard.
  useEffect(()=>{
    let live=true
    if(f&&!f.dirty&&!rev)call('editOpen',{project,name:f.name}).then(v=>{
      if(live&&!f.dirty&&v.hash!==f.hash){
        f.hash=v.hash;f.content=f.original=v.content;f.model?.setValue(v.content);redraw()
      }
    }).catch(()=>{})
    return ()=>{live=false}
  },[project,reload,f,rev])
  useEffect(()=>{document.querySelector('.editTabs .sel')?.scrollIntoView({inline:'nearest'})},[f,rev])
  const aux=()=>showPane(pane?'':'agent')
  const left=()=>T(side?'':'资源管理器')
  const lower=()=>panel(bottom?'':term.shells.length?'终端':'问题')
  const chat=()=>showCode(false)
  const openFolder=()=>act('project',{keepCurrent:true})
  const selectChat=()=>dialog({type:'search'})
  const shareLabel=tr('附带当前文件路径')
  const shareHint=tr('发送时只附带相对路径和保存状态。AI 可按权限读取磁盘文件，无法看到未保存的正文。')
  const ext=()=>M('plugins')
  const helper=()=>dialog({type:'help'})
  const editor=id=>()=>{const v=ctrl.current;if(!v)return notify('先打开一个可编辑文件');v.focus();v.trigger('techcode',id,null)}
  const commands={
    文件:[['打开文件',()=>act('workspaceFile',{project})],['新建文件',()=>M('file'),'Ctrl N'],['打开文件夹',openFolder,'Ctrl O'],['保存',save,'Ctrl S'],['在 VS Code 中打开项目',()=>act('openCode',{project})],['返回对话',chat],['退出',()=>act('quit'),'Ctrl Q']],
    编辑:[['撤销',editor('undo'),'Ctrl Z'],['重做',editor('redo'),'Ctrl Y'],['查找',editor('actions.find'),'Ctrl F'],['替换',editor('editor.action.startFindReplaceAction'),'Ctrl H'],['项目搜索',()=>T('搜索'),'Ctrl Shift F']],
    选择:[['全选',editor('editor.action.selectAll'),'Ctrl A'],['添加下一个匹配项',editor('editor.action.addSelectionToNextFindMatch'),'Ctrl D']],
    查看:[['命令面板',()=>M('cmd'),'Ctrl Shift P'],['切换侧栏',left,'Ctrl B'],['切换底部面板',lower,'Ctrl J'],['切换右侧栏',aux],['更改记录',changes],['浏览器',()=>act('browser')],['TechCode 扩展',ext],['切换深浅主题',()=>H(theme==='dark'?'light':'dark')]],
    转到:[['转到文件',()=>M('pick'),'Ctrl P'],['转到行',editor('editor.action.gotoLine'),'Ctrl G'],['转到符号',editor('editor.action.quickOutline'),'Ctrl Shift O']],
    运行:[['让 AI 运行',()=>launch('assist')],['运行文件或项目',()=>launch('run'),'F5'],['编译或检查',()=>launch('build'),'Ctrl Shift B']],
    终端:[['新建终端',()=>tty()],['显示终端',terminal,'Ctrl \u0060']],
    帮助:[['帮助与版权',helper],['检查更新',helper],['定时任务',()=>dialog({type:'timed'})],['设置',()=>dialog({type:'pref'}),'Ctrl ,']]
  }
  useEffect(()=>{
    const key=e=>{
      if(e.isComposing)return
      if((bar||modal)&&e.key==='Escape'){e.preventDefault();e.stopPropagation();close();return}
      if(modal||document.querySelector('.scrim,.pop')||e.altKey)return
      const hot=(e.ctrlKey?'Ctrl ':'')+(e.shiftKey?'Shift ':'')+e.key.toUpperCase()
      if(!['F5','F1','Ctrl Shift B','Ctrl Shift P','Ctrl N','Ctrl P','Ctrl S','Ctrl B','Ctrl J','Ctrl O','Ctrl Shift F','Ctrl \u0060'].includes(hot))return
      const fn=hot==='F1'?()=>M('cmd'):Object.values(commands).flat().find(o=>o[2]===hot)?.[1]
      if(fn){e.preventDefault();e.stopPropagation();close();fn()}
    }
    const outside=e=>{if(!e.target.closest('.ideMenu,.menubar'))B(null)}
    addEventListener('keydown',key,true);addEventListener('pointerdown',outside)
    return ()=>{removeEventListener('keydown',key,true);removeEventListener('pointerdown',outside)}
  })

  const shell=term.shells[term.shell],errors=!f||rev?[]:status.errors||[]
  const logo=<img src="techcode.ico" alt="TechCode"/>
  const activity=[['资源管理器','files','文件目录'],['搜索','search','搜索项目'],['更改记录','source-control','更改记录'],['运行与编译','debug-alt','运行与编译']]
  // Paint menus in Chromium's top layer, including above filtered wallpaper and Monaco.
  function menu(name){return <div className={'menuSlot '+(name==='菜单'?'allMenu':'')} key={name}>
    <button aria-label={name+'菜单'} aria-expanded={name===bar} className={name===bar?'sel':''} onClick={()=>B(name===bar?null:name)} onMouseEnter={()=>bar&&B(name)}>{name==='菜单'?<Glyph name="menu"/>:name}</button>
    {bar===name&&<div className="ideMenu" popover="manual" ref={openTitleMenu}>{(commands[name]||Object.values(commands).flat()).map(([title,go,key])=><button key={title} onClick={()=>{B(null);go()}}>{title}<kbd>{key}</kbd></button>)}</div>}
  </div>}
  return <div ref={outer} className={'workbench '+(side?'withFiles ':'')+(pane?'withAux':'')}>
    <div className="captionSurface"><header className="ideTitle drag">
      <button className="product" title="帮助与版权" onClick={helper}>{logo}<span>TechCode</span></button>
      <div className="menubar">{[...Object.keys(commands),'菜单'].map(menu)}</div>
      <div className="spacer"/>
      <Btn icon="arrow-left" label="上一个标签" disabled={b.index<=0} onClick={()=>select(b.index-1)}/>
      <Btn icon="arrow-right" label="下一个标签" disabled={b.index>=b.tabs.length-1} onClick={()=>select(b.index+1)}/>
      <button title={project} onContextMenu={projectMenu} className="centerFind" aria-label="快速打开" onClick={()=>M('pick')}><Glyph name="search"/><span className="truncate">{projectName(s)}</span></button>
      <div className="spacer"/>
      <button className="backChat" aria-label="对话模式" onClick={chat}><Glyph name="comment-discussion"/> 对话</button>
      <Btn icon={side?'layout-sidebar-left':'layout-sidebar-left-off'} label="切换侧栏" onClick={left}/>
      <Btn icon={bottom?'layout-panel':'layout-panel-off'} label="底部面板" onClick={lower}/>
      <Btn icon={pane?'layout-sidebar-right':'layout-sidebar-right-off'} label="切换右侧栏" onClick={aux}/>
    </header></div>
    <div className="ideBody">
      <div className="activities">
        {activity.map(([key,icon,label])=><Btn key={key} icon={icon} label={label} selected={side===key} onClick={()=>T(side===key?'':key)}/>)}
        <Btn icon="extensions" label="TechCode 扩展" onClick={ext}/>
        {agentButton}
        <Btn icon="globe" label="TechCode 浏览器" selected={pane==='web'} onClick={()=>pane==='web'?showPane(''):act('browser')}/>
        <div className="spacer"/>
        <Btn icon="account" label="帮助与版权" onClick={helper}/>
        <Btn icon="settings-gear" label="设置" onClick={()=>dialog({type:'pref'})}/>
      </div>
      {side&&<><aside className="primarySide" style={{width:explorer}}>
        <div className="sideTitle">{side}<span className="spacer"/><Btn icon="ellipsis" label="更多命令" onClick={()=>M('cmd')}/></div>
        {side==='资源管理器'&&<>
          <div className="folderGroup">
            <button onClick={()=>F(!fold)} title={project} onContextMenu={projectMenu}><Glyph name={fold?'chevron-right':'chevron-down'}/><b className="truncate">{projectName(s)}</b></button>
            <Btn icon="go-to-file" label="打开文件" onClick={()=>act('workspaceFile',{project})}/>
            <Btn icon="new-file" label="新建文件" onClick={()=>M('file')}/>
            <Btn icon="refresh" label="刷新目录" onClick={()=>R(n=>n+1)}/>
            <Btn icon="folder-opened" label="打开文件夹" onClick={openFolder}/>
          </div>
          <div className="filesArea">{!fold&&<Tree project={project} open={open} reload={reload} active={f?.name}/>}</div>
          <details className="recentRoots"><summary>最近文件夹</summary>
            {s.projects.slice(0,7).map(p=><button key={p} title={p} onClick={()=>p!==project&&act('project',{path:p,keepCurrent:true})}>{projectName(s,p)}</button>)}
            <button onClick={openFolder}>打开文件夹…</button>
          </details>
          <button className="sideBottom" onClick={changes}><Glyph name="chevron-right"/> 时间线</button>
        </>}
        {side==='搜索'&&<><input className="ideSearch" value={q} autoFocus placeholder="搜索项目内容" onChange={e=>Q(e.target.value)}/>
          <div className="filesArea results"><Results project={project} open={open} q={q} content/></div></>}
        {side==='更改记录'&&<>
          <div className="quiet">本项目的 Agent 写入与手动保存</div><div className="filesArea results">{rows.map(t=><button key={t.id} className={t.id===rev?.id?'sel':''} title={t.name} onClick={async()=>{const r=await act('timeline',{project,id:t.id});if(r){V(r);if(narrow())T('')}}}>
            <FileIcon name={t.name}/><span className="truncate">{basename(t.name)}<small>{t.source} · {fmt(t.time)}</small></span></button>)}
            {!rows.length&&<div className="quiet">首次保存后即可查看对比</div>}</div><small className="quiet">本机保留最近 500 次，最多 96 MB</small></>}
        {side==='运行与编译'&&<div className="runList">
          <button onClick={()=>launch('assist')}><Glyph name="sparkle"/> 让 AI 运行</button>
          <button onClick={()=>launch('run')}><Glyph name="play"/> 运行　 F5</button>
          <button onClick={()=>launch('build')}><Glyph name="tools"/> 编译或检查</button>
          <button onClick={terminal}><Glyph name="terminal"/> 打开终端</button>
          <button onClick={()=>act('openCode',{project})}><Glyph name="link-external"/> 在 VS Code 中打开</button>
          <small className="quiet">可读取本机与项目的 VS Code 配置，确认命令后运行。</small>
        </div>}
      </aside><Split name="侧栏宽度" resize={dx=>E(clamp(explorer+dx,170,420))}/></>}
      <section className="central">
        <div className="editHead">
          <div className="editTabs">
            {!f&&!rev&&<div className="sel">{logo}欢迎</div>}
            {b.tabs.map((t,i)=><div key={t.name} className={!rev&&f===t?'sel':''}>
              <button title={t.name} onClick={()=>select(i)}><FileIcon name={t.name}/><span className="truncate">{basename(t.name)}</span></button>
              <Btn icon={t.dirty?'circle-filled':'close'} label={'关闭 '+t.name} onClick={()=>remove(i)}/>
            </div>)}
            {rev&&<div className="sel"><Glyph name="diff"/> 对比 · {basename(rev.name)}<Btn icon="close" label="退出对比" onClick={()=>V(null)}/></div>}
          </div>
          <Btn icon="play" label="运行文件或项目" onClick={()=>launch('run')}/>
          <Btn icon="sparkle" label="让 AI 运行" onClick={()=>launch('assist')}/>
          <Btn icon="tools" label="编译或检查" onClick={()=>launch('build')}/>
          <Btn icon="layout-sidebar-right" label="Agent 侧栏" onClick={()=>showPane(pane==='agent'?'':'agent')}/>
          <Btn icon="ellipsis" label="编辑器命令" onClick={()=>M('cmd')}/>
        </div>
        {f||rev?<>
          <div className="pathBar"><span className="truncate">{(rev||f).name.split(/[\\/]/).join('　›　')}{rev&&'　 '+fmt(rev.time)+'　修改前 → 修改后'}</span><span className="spacer"/>
            {!rev&&<>{/\.(?:md|csv|tsv)$/i.test(f.name)&&<Btn icon="preview" label="预览文件" onClick={()=>peek(f.name)}/>}<Btn icon="word-wrap" label="切换自动换行" selected={wrap??info.wrap} onClick={()=>W(!(wrap??info.wrap))}/>
              <Btn icon="refresh" label="从磁盘重新载入" onClick={()=>open(f.name,false,true)}/>
              <Btn icon="attach" label="引用当前文件" disabled={locked||f.dirty} onClick={()=>{showPane('agent');add([f.name])}}/>
              <Btn icon="save" label="保存文件" disabled={!f.dirty} onClick={save}/>
            </>}
          </div>
          <CodeView file={f} revision={rev} {...{ctrl,change,info,theme,notify,status:A}} wrap={wrap??info.wrap}/>
        </>:<div className="ideHome"><div>
          <h1>TechCode</h1><span>代码工作台</span>
          <article><section><h3>开始</h3>
            {[['go-to-file','打开文件',()=>act('workspaceFile',{project})],['new-file','新建文件…',()=>M('file')],['folder-opened','打开文件夹…',openFolder],['go-to-file','查找项目文件…',()=>M('pick')],['terminal','打开终端',terminal]].map(([icon,name,go])=><button key={icon} onClick={go}><Glyph name={icon}/>{name}</button>)}
            <h3>最近</h3>{s.projects.slice(0,5).map(p=><button key={p} title={p} onClick={()=>p===project?T('资源管理器'):act('project',{path:p})}><span className="truncate">{projectName(s,p)}</span></button>)}
          </section>
          <section><h3>快捷操作</h3>{['命令面板','项目搜索','运行文件或项目','编译或检查','切换底部面板'].map(name=>{
            const op=Object.values(commands).flat().find(o=>o[0]===name)
            return <button className="shortcut" key={name} onClick={op[1]}>{name}<kbd>{op[2]}</kbd></button>
          })}</section></article>
        </div></div>}
        {bottom&&<><Split vertical name="底部高度" resize={dy=>Z(clamp(height-dy,114,720))}/>
          <div className="bottomPane" style={{height}}>
            <header><button className={bottom==='问题'?'chosen':''} onClick={()=>panel('问题')}>问题 {errors.length||''}</button>
              <button className={bottom==='终端'?'chosen':''} onClick={terminal}>终端</button><span className="spacer"/>
              {bottom==='终端'&&shell&&<><select aria-label="切换终端" value={term.shell} onChange={e=>{term.shell=+e.target.value;redraw()}}>{term.shells.map((sh,i)=><option key={sh.id} value={i}>{i+1}　{tr('终端')}</option>)}</select>
                <Btn label="结束此终端" icon="trash" onClick={()=>{shell.close();term.shells.splice(term.shell,1);term.shell=Math.max(0,term.shell-1);if(!term.shells.length)panel('');redraw()}}/></>}
              <Btn label="新建终端" icon="add" onClick={()=>tty()}/><Btn label="收起底部面板" icon="close" onClick={()=>panel('')}/>
            </header>
            {bottom==='终端'&&shell?<Console session={shell} retry={name=>launch('assist',name)} notify={notify} theme={theme}/>:<div className="issues">{errors.length?errors.map((e,i)=><button key={i} onClick={()=>{ctrl.current.setPosition({lineNumber:e.startLineNumber,column:e.startColumn});ctrl.current.revealLineInCenter(e.startLineNumber);ctrl.current.focus()}}>{e.message}　[{e.startLineNumber}, {e.startColumn}]</button>):'当前文件未报告问题。'}</div>}
          </div></>}
      </section>

      {pane&&<><Split name="右侧栏宽度" resize={dx=>G(clamp(right-dx,304,920))}/>
        <aside className="aux" style={{width:pane==='agent'?right:Math.max(right,Math.min(innerWidth*.42,520))}}>
          <div className="auxHead">
            <button className={pane==='agent'?'chosen':''} onClick={()=>showPane('agent')}>Agent {s.pending.length?'· 待确认':''}</button>
            <button className={pane==='web'?'chosen':webAlive?'liveWeb':''} onClick={()=>act('browser')}>浏览器</button>
            <div className="spacer"/>
            {docPane&&<Btn icon="preview" label="最近预览" onClick={()=>showPane("docs")}/>}
            <Btn icon="add" label="在工作目录中新建对话" onClick={()=>act('workspaceChat',{project})}/>
            <Btn icon="history" label="工作目录中的对话" onClick={selectChat}/>
            <Btn icon="screen-full" label="返回主对话" onClick={chat}/>
            <Btn icon="close" label="隐藏辅助栏" onClick={()=>showPane('')}/>
          </div>
          {pane==='agent'&&<div className="ideBinding">
            <button className="ideCrumb" title={project+' · '+(s.current?.title||tr('新对话'))} onClick={selectChat}>
              <Glyph name="folder"/><span className="truncate">{projectName(s)}</span><ChevronRight size={13}/>
              <b className="truncate" translate="no">{s.current?.title||tr('新对话')}</b><ChevronDown size={13}/>
            </button>
            {f&&!rev&&<button className="shareTab" title={shareHint+'\n'+f.name} aria-label={shareLabel} aria-pressed={shareTab}
              onClick={()=>{localStorage['ide.shareTab']=shareTab?'off':'on';Share(!shareTab)}}>
              <Glyph name={shareTab?'check':'circle-slash'}/><span>{tr(shareTab?'附带路径':'不附带路径')}</span>
              <b className="truncate" translate="no">{f.name}</b>{f.dirty&&<small>未保存</small>}
            </button>}
          </div>}
          {pane==='web'?<Web hide={()=>showPane('')} connect={s.computerEnabled?()=>act('computer',{kind:'desktop',scope:desktopScope(s)}):null}/>:pane==='docs'?docPane:pane==='workers'?agentPanel:agent}
        </aside></>}
    </div>
    <footer className="vsStatus">
      <button title="打开项目" onClick={openFolder}><Glyph name="remote"/></button>
      <button title="更改记录" onClick={changes}><Glyph name="history"/> {f?.dirty?'未保存':'时间线'}</button>
      <button title="问题" onClick={()=>panel('问题')}><Glyph name="error"/> {errors.filter(e=>e.severity===8).length} <Glyph name="warning"/> {errors.filter(e=>e.severity===4).length}</button>
      <span className="spacer"/>
      {f&&!rev&&<><button onClick={editor('editor.action.gotoLine')}>行 {status.pos?.lineNumber||1}，列 {status.pos?.column||1}</button>
        <span>{info.spaces?'空格':'制表符'} {info.tabSize}</span><span>UTF-8</span><span>{f.eol==='\r\n'?'CRLF':'LF'}</span><span>{status.language||'文本'}</span></>}
      <button title="Agent" onClick={()=>showPane('agent')}><Glyph name="comment-discussion"/>{s.pending.length?'待确认':s.pool.length?s.pool.length+' 个任务':'Agent'}</button>
      <button title="任务队列" onClick={()=>dialog({type:'queue'})}><Glyph name={s.pool.some(x=>x.status==='approval')?'bell-dot':'bell'}/></button>
    </footer>
    {['cmd','pick'].includes(modal)&&<Picker {...{commands,project,open,mode:modal,close}}/>}
    {modal==='assist'&&<AssistRun {...{project,act,close}} name={runName} manual={()=>M('run')}
      onRun={(cmd,target)=>{close();tty(cmd,target)}}/>}
    {['build','run'].includes(modal)&&<RunDialog key={project+modal} name={runName} {...{project,mode:modal,act,close,locked}}
      onRun={(cmd,target)=>{close();tty(cmd,target)}} onPick={()=>act('workspaceFile',{project})}
      diagnose={note=>{close();diagnose(note)}}/>}
    {modal==='file'&&<Dialog title="新建文件" close={close}><form onSubmit={e=>{e.preventDefault();open(e.target.file.value,true)}}>
      <div className="inputField"><input name="file" required autoFocus placeholder="项目相对路径，如 src/main.py"/></div>
      <p className="fine">按 Ctrl + S 后才会写入磁盘。</p><div className="actionrow"><button className="btn primary">开始编辑</button></div>
    </form></Dialog>}
    {modal==='plugins'&&<CodeExtensions {...{info,close,refresh}}><MicrosoftExtensions {...{info,act,project,refresh,close}}/></CodeExtensions>}
  </div>
}
