import {useRef,useState,useEffect,useLayoutEffect} from 'react'
import {basicSetup,EditorView} from 'codemirror'
import {EditorState,Compartment,Prec} from '@codemirror/state'
import {keymap} from '@codemirror/view'
import {indentWithTab} from '@codemirror/commands'
import {indentUnit} from '@codemirror/language'
import {javascript} from '@codemirror/lang-javascript'
import {python} from '@codemirror/lang-python'
import {cpp} from '@codemirror/lang-cpp'
import {css} from '@codemirror/lang-css'
import {html} from '@codemirror/lang-html'
import {markdown} from '@codemirror/lang-markdown'
import {json} from '@codemirror/lang-json'
import {oneDark} from '@codemirror/theme-one-dark'
import {Files,Folder,ChevronRight,ChevronDown,CodeXml,Blocks,ExternalLink,FolderOpen,FileCode2,X,Plus,Save,RotateCw,Paperclip,Search,ArrowUpRight,FolderTree,WrapText,Braces} from 'lucide-react'
import {IconBtn,call,Dialog,basename} from './widgets.jsx'
const buffers=new Map(),skin=new Compartment()
const phrases=EditorState.phrases.of({'Find':'查找','Replace':'替换','next':'下一个','previous':'上一个','all':'全部','match case':'区分大小写','regexp':'正则表达式','by word':'整词匹配','replace':'替换','replace all':'替换全部','close':'关闭','Go to line':'转到行','go':'前往'})
const syntax=name=>{
  const ext=name.toLowerCase().split('.').at(-1)
  if(/^[mc]?[jt]sx?$/.test(ext))return javascript({typescript:ext.includes('t'),jsx:ext.endsWith('x')})
  return ({md:markdown,json,jsonc:json,c:cpp,cpp,h:cpp,hpp:cpp,py:python,css,html,htm:html})[ext]?.()||[]
}
function CodeExtensions({info,close,act,project,refresh}){
  const [q,Q]=useState(''),v=q.trim(),search=v.toLowerCase()
  const rows=info.extensions.filter(e=>(e.id+' '+e.name).toLowerCase().includes(search))
  const open=id=>act('openCode',{project,id})
  return <Dialog title="VS Code 扩展" close={close}>
    <div className="split"><b>{info.exe?'已找到 VS Code '+info.version:'未找到 VS Code'}</b>
      <IconBtn label="重新检测 VS Code" icon={RotateCw} onClick={refresh}/></div>
    {info.exe&&<div className="pathLine">{info.exe}</div>}
    <p className="fine">内置编辑器沿用缩进、字号和换行偏好。扩展、调试器和语言服务在本机 VS Code 中运行。可搜索微软市场，在扩展详情页右上角点击「在 VS Code 打开」。</p>
    <form className="extSearch" onSubmit={e=>{e.preventDefault();act('market',{q:v})}}>
      <div className="inputField"><Search size={16}/><input aria-label="搜索 VS Code 扩展" placeholder="名称或 publisher.extension" value={q} onChange={e=>Q(e.target.value)} autoFocus maxLength={160}/></div>
      <button className="btn">搜索市场 <ArrowUpRight size={15}/></button>
    </form>
    {info.exe&&/^[\w-]+\.[\w-]+$/.test(v)&&<button className="btn" onClick={()=>open(v)}>在 VS Code 中查看该 ID</button>}
    <div className="sectionTop"><h3>本机已安装</h3><small>{rows.length} / {info.extensions.length}</small></div>
    <div className="codePlugins">{rows.map(r=><button key={r.id} title={r.id} disabled={!info.exe} onClick={()=>open(r.id)}>
      <Blocks size={17}/><span><b className="truncate">{r.name}</b><small>{r.id}</small></span><small>{r.version}</small><ArrowUpRight size={15}/></button>)}
      {!rows.length&&<p className="fine">没有匹配的本机扩展。</p>}</div>
  </Dialog>
}
function Tree({folder='',open,active,reload,depth=0}){
  const [s,S]=useState(),[dirs,D]=useState({})
  useEffect(()=>{
    let alive=true
    call('list',{name:folder}).then(v=>alive&&S(v)).catch(e=>alive&&S({error:e.message}))
    return ()=>{alive=false}
  },[folder,reload])
  return <div className="codeTree">
    {s?.items?.map(o=><div key={o.path}>
      <button className={active===o.path?'sel':''} title={o.path} onClick={()=>o.dir?D({...dirs,[o.name]:!dirs[o.name]}):open(o.path)}>
        {o.dir?<>{dirs[o.name]?<ChevronDown size={13}/>:<ChevronRight size={13}/>}<Folder size={15}/></>:<FileCode2 size={14}/>}
        <span className="truncate">{o.name}</span>
      </button>
      {o.dir&&dirs[o.name]&&depth<32&&<Tree folder={o.path} depth={depth+1} {...{open,active,reload}}/>}
    </div>)}
    <small>{s?.error||(!s?'正在读取…':s.more?'显示前 300 项':!s.items.length?'目录为空':'')}</small>
  </div>
}
function CodeView({file,theme,save,change,info,wrap}){
  const parent=useRef(),v=useRef(),handlers=useRef()
  handlers.current={save,change}
  useLayoutEffect(()=>{
    const listener=EditorView.updateListener.of(u=>{
      if(u.docChanged){
        file.content=u.state.doc.sliceString(0,u.state.doc.length,file.eol)
        const dirty=file.hash===null||file.content!==file.original
        if(file.dirty!==dirty){file.dirty=dirty;file.handlers.change()}
      }
      if(u.docChanged||u.selectionSet){
        const pos=u.state.selection.main.head,line=u.state.doc.lineAt(pos)
        const el=u.view.dom.closest('.codeSpace')?.querySelector('.caret')
        if(el)el.textContent='行 '+line.number+'，列 '+(pos-line.from+1)
      }
    })
    file.handlers={change:()=>handlers.current.change(),save:()=>handlers.current.save()}
    const state=file.state||EditorState.create({doc:file.content,extensions:[EditorView.cspNonce.of('dGVjaGNvZGU='),basicSetup,syntax(file.name),phrases,listener,skin.of([]),
      Prec.high(keymap.of([{key:'Mod-s',run:()=>{file.handlers.save();return true}},indentWithTab]))]})
    const view=v.current=new EditorView({state,parent:parent.current})
    view.scrollDOM.scrollTop=file.top||0;view.focus()
    return ()=>{file.state=view.state;file.top=view.scrollDOM.scrollTop;view.destroy();file.handlers=null}
  },[file])
  useLayoutEffect(()=>{
    const m=matchMedia('(prefers-color-scheme: dark)')
    const update=()=>v.current.dispatch({effects:skin.reconfigure([theme==='dark'||theme==='system'&&m.matches?oneDark:[],
      wrap?EditorView.lineWrapping:[],EditorState.tabSize.of(info.tabSize),indentUnit.of(info.spaces?' '.repeat(info.tabSize):'\t')])})
    update();m.addEventListener('change',update)
    return ()=>m.removeEventListener('change',update)
  },[file,info,wrap,theme])
  return <div ref={parent} className="cmWrap" style={{fontSize:info.fontSize}}/>
}
export function Editor({project,add,act,notify,dirty,theme,locked}){
  if(!buffers.has(project))buffers.set(project,{tabs:[],index:0})
  const b=buffers.get(project),f=b.tabs[b.index]
  const [info,I]=useState({tabSize:4,spaces:true,fontSize:14,extensions:[]}),[modal,M]=useState(''),[n,N]=useState(0)
  const [tree,T]=useState(window.innerWidth>1020||!f),[reload,R]=useState(0),[wrap,W]=useState(null)
  const redraw=()=>N(i=>i+1)
  const refresh=()=>act('codeInfo').then(v=>v&&I(v))
  const close=()=>M('')
  function change(){
    const count=[...buffers.values()].flatMap(x=>x.tabs).filter(x=>x.dirty).length
    dirty(count);call('editDirty',{count});redraw()
  }
  const allowed=async f=>!f?.dirty||await act('discard')
  async function open(name,create=false,force=false){
    const existing=b.tabs.findIndex(t=>t.name.toLowerCase()===name.toLowerCase())
    if(existing>=0&&!force){b.index=existing;redraw();close();if(innerWidth<=1020)T(false);return}
    if(force&&!await allowed(f))return
    const v=await act('editOpen',{project,name,create})
    if(!v)return
    const i=b.tabs.findIndex(t=>t.name.toLowerCase()===v.name.toLowerCase())
    b.index=i>=0?i:b.tabs.length
    if(i<0||force)b.tabs[b.index]={...v,original:v.content,eol:v.content.includes('\r\n')?'\r\n':'\n',dirty:create}
    change();close();if(innerWidth<=1020)T(false)
  }
  async function save(){
    if(!f?.dirty)return
    const content=f.content
    const v=await act('editSave',{project,name:f.name,hash:f.hash,content})
    if(v){f.original=content;f.hash=v.hash;f.dirty=f.content!==content;change();R(v=>v+1);notify('已保存 '+f.name)}
  }
  async function remove(i){
    if(!await allowed(b.tabs[i]))return
    b.tabs.splice(i,1)
    if(i<=b.index)b.index=Math.max(0,b.index-1)
    change()
  }
  useEffect(()=>{refresh()},[project])
  useEffect(()=>{
    const key=e=>{if(e.key==='Escape'&&modal){e.preventDefault();close()}}
    addEventListener('keydown',key,true);return ()=>removeEventListener('keydown',key,true)
  },[modal])
  useEffect(()=>{document.querySelector('.editTabs .sel')?.scrollIntoView({inline:'nearest'})},[f])
  return <section className="codeSpace">
    <header><IconBtn label="文件目录" icon={FolderTree} className={tree?'sel':''} onClick={()=>T(!tree)}/>
      <b title={project} className="truncate">{basename(project)}</b>
      <IconBtn label="新建文件" icon={Plus} onClick={()=>M('file')}/>
      <IconBtn label="刷新目录" icon={RotateCw} onClick={()=>R(reload+1)}/>
      <div className="spacer"/>
      <button className="codeLink" onClick={()=>M('plugins')} aria-label="VS Code 扩展" title="VS Code 扩展"><Blocks size={16}/><span>扩展</span></button>
      <button className="codeLink" onClick={()=>info.exe?act('openCode',{project}):M('plugins')} title="在本机 VS Code 中打开项目"><ExternalLink size={15}/>VS Code</button>
    </header>
    <div className="editArea">
      {tree&&<aside><Tree open={open} reload={reload} active={f?.name}/></aside>}
      <div className="editorBody">
        {f?<><div className="editTabs">{b.tabs.map((t,i)=><div key={t.name} className={f===t?'sel':''}>
          <button title={t.name} onClick={()=>{b.index=i;redraw()}}><span className="truncate">{basename(t.name)}</span>{t.dirty&&<i/>}</button>
          <IconBtn label={'关闭 '+t.name} size={13} icon={X} onClick={()=>remove(i)}/></div>)}</div>
          <div className="editBar"><span className="truncate" title={f.name}>{f.name}</span><div className="spacer"/>
            <IconBtn label="切换自动换行" icon={WrapText} className={(wrap??info.wrap)?'sel':''} onClick={()=>W(!(wrap??info.wrap))}/>
            <IconBtn label="从磁盘重新载入" icon={RotateCw} onClick={()=>open(f.name,false,true)}/>
            <IconBtn label="引用当前文件" icon={Paperclip} disabled={locked||f.dirty} onClick={()=>add([f.name])}/>
            <IconBtn label="保存文件" icon={Save} disabled={!f.dirty} className={f.dirty?'warm':''} onClick={save}/>
          </div>
          <CodeView file={f} {...{save,change,info,theme}} wrap={wrap??info.wrap}/>
        </>:<div className="codeEmpty"><Braces size={40} strokeWidth={1.3}/><b>在这里编辑项目文件</b>
          <button className="btn" onClick={()=>M('file')}><Plus size={16}/>新建文件</button>
          <small>Ctrl + S 保存　 Ctrl + F 查找与替换</small></div>}
      </div>
    </div>
    <footer><span>{f?.dirty?'● 未保存':f?'已保存到项目':'代码模式'}</span><span className="spacer"/>{f&&<><span key={f.name} className="caret"/><span>{f.eol==='\r\n'?'CRLF':'LF'}</span><span>UTF-8</span></>}</footer>
    {modal==='file'&&<Dialog title="新建文件" close={close}><form onSubmit={e=>{e.preventDefault();open(e.target.file.value,true)}}>
      <div className="inputField"><input name="file" required autoFocus placeholder="项目相对路径，如 src/main.py"/></div>
      <p className="fine">按 Ctrl + S 后才会写入磁盘。</p><div className="actionrow"><button className="btn primary">开始编辑</button></div>
    </form></Dialog>}
    {modal==='plugins'&&<CodeExtensions {...{info,act,project,refresh,close}}/>}
  </section>
}
