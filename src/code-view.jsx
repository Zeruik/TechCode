import {useRef,useLayoutEffect,useEffect,useState} from 'react'
import {editorPack} from './editor-locales.mjs'
let promise
const script=name=>new Promise((resolve,reject)=>{
  const el=document.createElement('script')
  el.src='./'+name;el.onload=resolve;el.onerror=reject;document.head.append(el)
})
export function engine(){
  return promise??=(async()=>{
    const style=document.createElement('link');style.rel='stylesheet';style.href='./monaco.css'
    document.head.append(style)
    const pack=editorPack(document.documentElement.lang)
    if(pack)await script(pack)
    await script('monaco.js')
    if(!window.techEditor)throw Error()
    return window.techEditor
  })()
}
function colors(m,info,theme){
  const selected=info.packs?.theme
  if(!selected)return theme==='dark'?'vs-dark':'vs'
  m.editor.defineTheme('techcode-palette',selected)
  return 'techcode-palette'
}
export function CodeView({file,revision,change,info,theme,wrap,ctrl,status,notify}){
  const parent=useRef(),handlers=useRef()
  const [m,M]=useState(window.techEditor)
  handlers.current={change,wrap,info,theme,status}
  useEffect(()=>{engine().then(M).catch(()=>notify('编辑器加载失败，请重新打开 TechCode。'))},[])
  useLayoutEffect(()=>{
    if(!m)return
    const base={automaticLayout:true,fontFamily:'Consolas, "Courier New", monospace',fontSize:info.fontSize,links:false,theme:theme==='dark'?'vs-dark':'vs',padding:{top:4},scrollBeyondLastLine:false,minimap:{enabled:!revision,scale:1,maxColumn:90},stickyScroll:{enabled:false},wordWrap:wrap?'on':'off'}
    const id=(revision||file).name.replaceAll('\\','/')
    function model(content){
      return m.editor.createModel(content||'',undefined,m.Uri.from({scheme:'inmemory',path:'/'+crypto.randomUUID()+'/'+id}))
    }
    if(revision){
      const original=model(revision.before),modified=model(revision.after)
      const view=m.editor.createDiffEditor(parent.current,{...base,readOnly:true,renderSideBySide:true,renderSideBySideInlineBreakpoint:610,ignoreTrimWhitespace:false})
      view.setModel({original,modified})
      return ()=>{view.dispose();original.dispose();modified.dispose()}
    }
    const text=file.model??=model(file.content)
    text.updateOptions({tabSize:info.tabSize,insertSpaces:info.spaces})
    const view=ctrl.current=m.editor.create(parent.current,{...base,model:text})
    if(file.viewState)view.restoreViewState(file.viewState)
    if(file.targetLine){view.setPosition({lineNumber:file.targetLine,column:1});view.revealLineInCenter(file.targetLine);delete file.targetLine}
    const updateStatus=()=>{
      const pos=view.getPosition()
      const errors=m.editor.getModelMarkers({resource:text.uri}).filter(v=>v.severity>=4)
      handlers.current.status({language:text.getLanguageId(),pos,errors})
    }
    const pos=view.onDidChangeCursorPosition(updateStatus),markers=m.editor.onDidChangeMarkers(updateStatus)
    const content=view.onDidChangeModelContent(()=>{
      file.content=text.getValue(undefined,true)
      const dirty=file.hash===null||file.content!==file.original
      if(file.dirty!==dirty){file.dirty=dirty;handlers.current.change()}
    })
    view.focus();updateStatus()
    return ()=>{content.dispose();markers.dispose();pos.dispose();file.viewState=view.saveViewState();view.dispose();ctrl.current=null}
  },[file,revision,m])
  useLayoutEffect(()=>{
    if(m)m.editor.setTheme(colors(m,info,theme))
    if(!revision&&ctrl.current){
      ctrl.current.updateOptions({fontSize:info.fontSize,wordWrap:wrap?'on':'off'})
      ctrl.current.getModel().updateOptions({tabSize:info.tabSize,insertSpaces:info.spaces})
    }
  },[info,wrap,theme,m,revision,file])
  return <div ref={parent} className="codeSurface">{!m&&<small>正在打开编辑器…</small>}</div>
}
