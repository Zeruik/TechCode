import {editor,languages,Uri,typescript,json} from 'monaco-editor'
globalThis.MonacoEnvironment={
  getWorker(_id,label){
    const file={typescript:'ts',javascript:'ts',json:'json',css:'css',less:'css',scss:'css',html:'html',handlebars:'html',razor:'html'}[label]||'editor'
    return new Worker('techcode://desktop/worker-'+file+'.js',{name:label})
  }
}
json.jsonDefaults.setDiagnosticsOptions({validate:true,enableSchemaRequest:false})
for(const api of [typescript.javascriptDefaults,typescript.typescriptDefaults]){
  api.setCompilerOptions({...api.getCompilerOptions(),target:99,jsx:4,allowJs:true,noEmit:true})
}

// Keep editable models (including undo history), but release the TS compiler
// when its language is no longer shown. Monaco resets the worker on a
// configuration change and recreates it lazily when a model reattaches.
const defaults={javascript:typescript.javascriptDefaults,typescript:typescript.typescriptDefaults}
for(const api of Object.values(defaults))api.setDiagnosticsOptions({...api.getDiagnosticsOptions(),onlyVisible:true})
let idle
editor.onDidCreateEditor(view=>{
  view.onDidDispose(()=>{
    clearTimeout(idle)
    idle=setTimeout(()=>{
      const active=new Set(editor.getModels().filter(m=>m.isAttachedToEditor()).map(m=>m.getLanguageId()))
      for(const [lang,api] of Object.entries(defaults)){
        if(!active.has(lang))api.setDiagnosticsOptions({...api.getDiagnosticsOptions()})
      }
    },8000)
  })
})

globalThis.techEditor={editor,languages,Uri}
