import {useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react'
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
  const assisted=target?.mode==='assist',listeners=new Set()
  let status={label:'正在启动'},started=false,closed=false
  const set=value=>{status=value;for(const f of listeners)f()}
  const start=()=>{
    if(started)return
    started=true
    if(assisted)terminal.writeln(tr('工作目录')+' · '+project.replace(/[\0-\x1f]/g,' '))
    if(command)terminal.writeln(command.replace(/[\0-\x1f]/g,' '))
    return post('new',{command,target,cols:terminal.cols,rows:terminal.rows}).then(()=>{
      if(!status.final&&!status.pending)set({label:'运行中'})
    }).catch(e=>{
      if(closed)return
      terminal.writeln(e.message)
      set({label:'未能启动',reason:e.message,final:true})
      return e.message
    })
  }
  const off=window.desktop.listen(e=>{
    if(e.type!=='tty'||e.id!==id)return
    if(e.data!==undefined)terminal.write(e.data)
    else {
      const label=e.stopped?'已停止':'进程已退出',code=Number.isInteger(e.exitCode)&&!e.stopped?e.exitCode:null
      terminal.writeln('\r\n'+tr(label)+(code!=null?' · '+code:''))
      set({label,code,final:true})
    }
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
  const session={id,project,terminal,fit,node,post,command,target,start,assisted,
    snapshot:()=>status,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn)},
    stop:async notify=>{
      if(status.pending||status.final)return
      set({label:'停止中',pending:true})
      try{await post('stop')}catch(e){if(!status.final)set({label:'运行中'});notify(e.message)}
    },
    close(){closed=true;off();listeners.clear();post('stop').catch(()=>{});terminal.dispose()}}
  // A confirmed launch belongs to this click, not a future panel mount.
  if(assisted)start()
  return session
}
function RunStatus({session,notify,retry}){
  const state=useSyncExternalStore(session.subscribe,session.snapshot)
  const [open,show]=useState(false)
  return <><div className="programStatus">
    <button className="truncate" aria-label={tr('执行命令')} aria-expanded={open} title={session.command}
      onClick={()=>show(!open)}>{open?'▾':'▸'} {session.target.entry}</button>
    <span className="spacer"/>
    <b className={state.code||state.reason?'warm':''} role="status">{tr(state.label)}{state.code!=null?' · '+state.code:''}</b>
    {!state.final?<button disabled={state.pending} onClick={()=>session.stop(notify)}>停止</button>:
      retry&&<button onClick={()=>retry(session.target.entry)}>重试</button>}
  </div>
  {open&&<div className="programReceipt" tabIndex={0}>
    <code>{tr('工作目录')} · {session.project}</code><code>{session.command}</code>
    {state.reason&&<small>{state.reason}</small>}
  </div>}</>
}
export function Console({session,notify,theme,retry}){
  const ref=useRef()
  useLayoutEffect(()=>{
    const {terminal,fit,node}=session
    ref.current.append(node)
    if(!session.opened){
      session.opened=true;terminal.open(node);fit.fit()
      session.start()?.then(message=>{if(message)notify(message)})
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
  return <>{session.assisted&&<RunStatus key={session.id} {...{session,notify,retry}}/>}<div className="terminalView" ref={ref}/></>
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
