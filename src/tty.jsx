import {useLayoutEffect,useRef} from 'react'
import {Terminal} from '@xterm/xterm'
import {FitAddon} from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import {call} from './widgets.jsx'

export function newShell(project,command){
  const terminal=new Terminal({fontFamily:'Consolas, monospace',fontSize:13,scrollback:3500,allowProposedApi:false,theme:{background:'#1e1e1e'},linkHandler:{activate:()=>{}}})
  const fit=new FitAddon()
  terminal.loadAddon(fit)
  const id=crypto.randomUUID(),node=document.createElement('div')
  node.style.height='100%'
  const post=(op,opts={})=>call('tty',{project,id,op,...opts})
  const off=window.desktop.listen(e=>{
    if(e.type!=='tty'||e.id!==id)return
    if(e.data!==undefined)terminal.write(e.data)
    else terminal.writeln('\r\n进程已退出 · '+e.exitCode)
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
  return {id,terminal,fit,node,post,command,close(){off();post('stop').catch(()=>{});terminal.dispose()}}
}
export function Console({session,notify,theme}){
  const ref=useRef()
  useLayoutEffect(()=>{
    const {terminal,fit,node,post,command}=session
    ref.current.append(node)
    if(!session.opened){
      session.opened=true;terminal.open(node);fit.fit()
      if(command)terminal.writeln(command.replace(/[\0-\x1f]/g,' '))
      post('new',{command,cols:terminal.cols,rows:terminal.rows}).catch(e=>{terminal.writeln(e.message);notify(e.message)})
    }
    terminal.options.theme=theme==='dark'?{background:'#1e1e1e'}:{background:'#fff',foreground:'#222',cursor:'#333',selectionBackground:'#add6ff'}
    const observer=new ResizeObserver(()=>{if(node.clientWidth>40&&node.clientHeight>40)fit.fit()})
    observer.observe(node);terminal.focus()
    return ()=>{observer.disconnect();node.remove()}
  },[session,theme])
  return <div className="terminalView" ref={ref}/>
}
