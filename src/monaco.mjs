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
globalThis.techEditor={editor,languages,Uri}
