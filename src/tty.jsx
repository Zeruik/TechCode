import {useLayoutEffect,useRef,useState} from 'react'
import {Terminal} from '@xterm/xterm'
import {FitAddon} from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import {call,IconBtn,projectName} from './widgets.jsx'
import {Plus,Trash2,X,TerminalSquare} from 'lucide-react'
import {tr} from './i18n.mjs'

const pools=new Map()
// Editors and chat share sessions by project. Hiding a panel just detaches the view.
export function terminalPool(project){
  if(!pools.has(project))pools.set(project,{shells:[],shell:0})
  return pools.get(project)
}
export function newShell(project,command='',target){
  const terminal=new Terminal({fontFamily:'Consolas, monospace',fontSize:13,scrollback:3500,allowProposedApi:false,allowTransparency:true,theme:{background:'#1e1e1e'},linkHandler:{activate:()=>{}}})
  const fit=new FitAddon()
  terminal.loadAddon(fit)
  const id=crypto.randomUUID(),node=document.createElement('div')
  node.style.height='100%'
  const post=(op,opts={})=>call('tty',{project,id,op,...opts})
  const off=window.desktop.listen(e=>{
    if(e.type!=='tty'||e.id!==id)return
    if(e.data!==undefined)terminal.write(e.data)
    else terminal.writeln('\r\n'+tr('进程已退出')+' · '+e.exitCode)
  })
  terminal.onData(data=>post('data',{data}).catch(()=>{}))
  terminal.onResize(size=>post('resize',size).catch(()=>{}))
  terminal.attachCustomKeyEventHandler(e=>{
    if(e.ctrlKey&&e.key==='c'&&terminal.hasSelection()){
      if(e.type==='keydown'){call('copy',{text:terminal.getSelection()});terminal.clearSelection()}
      return false
    }
    return true
  })
  return {id,terminal,fit,node,post,command,target,close(){off();post('stop').catch(()=>{});terminal.dispose()}}
}
export function Console({session,notify,theme}){
  const ref=useRef()
  useLayoutEffect(()=>{
    const {terminal,fit,node,post,command}=session
    ref.current.append(node)
    if(!session.opened){
      session.opened=true;terminal.open(node);fit.fit()
      if(command)terminal.writeln(command.replace(/[\0-\x1f]/g,' '))
      post('new',{command,target:session.target,cols:terminal.cols,rows:terminal.rows}).catch(e=>{terminal.writeln(e.message);notify(e.message)})
    }
    const opaque=matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)')
    const root=document.documentElement
    const syncTheme=()=>{
      const palette=theme==='dark'?{background:'#1e1e1e'}:{background:'#fff',foreground:'#222',cursor:'#333',selectionBackground:'#add6ff'}
      if(ref.current.closest('.coding')&&root.dataset.wall&&root.dataset.wall!=='off'&&!opaque.matches)
        palette.background='#00000000'
      terminal.options.theme=palette
    }
    syncTheme()
    const watchWall=new MutationObserver(syncTheme)
    watchWall.observe(root,{attributes:true,attributeFilter:['data-wall']})
    opaque.addEventListener('change',syncTheme)
    const observer=new ResizeObserver(()=>{if(node.clientWidth>40&&node.clientHeight>40)fit.fit()})
    observer.observe(node);terminal.focus()
    return ()=>{observer.disconnect();watchWall.disconnect();opaque.removeEventListener('change',syncTheme);node.remove()}
  },[session,theme])
  return <div className="terminalView" ref={ref}/>
}
export function TerminalPane({s,notify,hide}){
  const pool=terminalPool(s.project)
  const [,R]=useState(0),redraw=()=>R(v=>v+1)
  const session=pool.shells[pool.shell]
  const media=matchMedia('(prefers-color-scheme: dark)')
  useLayoutEffect(()=>{
    media.addEventListener('change',redraw)
    return ()=>media.removeEventListener('change',redraw)
  },[])
  const theme=s.theme==='system'?(media.matches?'dark':'light'):s.theme
  function add(){
    if(pool.shells.length>=8)return notify(tr('请先结束一个终端'))
    pool.shell=pool.shells.length;pool.shells.push(newShell(s.project));redraw()
  }
  function stop(){
    session.close();pool.shells.splice(pool.shell,1);pool.shell=Math.max(0,pool.shell-1)
    if(pool.shells.length)redraw()
    else hide()
  }
  return <section className="terminalPane" aria-label="终端">
    <header>
      <TerminalSquare size={16}/><b title={s.project} className="truncate">{projectName(s)}</b>
      <span className="spacer"/>
      {session&&<select aria-label="切换终端" value={pool.shell} onChange={e=>{pool.shell=Number(e.target.value);redraw()}}>
        {pool.shells.map((v,i)=><option key={v.id} value={i}>{i+1} · {tr('终端')}</option>)}
      </select>}
      <IconBtn icon={Plus} label="新建终端" onClick={add}/>
      {session&&<IconBtn icon={Trash2} label="结束此终端" onClick={stop}/>}
      <IconBtn icon={X} label="收起" onClick={hide}/>
    </header>
    {session?<Console session={session} theme={theme} notify={notify}/>:<button className="btn" onClick={add}>新建终端</button>}
  </section>
}
