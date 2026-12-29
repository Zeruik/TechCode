import {host} from './fixture-plugin-host.mjs'
import {appendFileSync} from 'node:fs'
import {join} from 'node:path'

const [root,phase,port]=process.argv.slice(2)
const h=host(root)
try{
  if(phase==='start'||phase.startsWith('cut-')){
    if(phase.startsWith('cut-')){
      // Crash only this disposable process, between the private journal's
      // SQLite commit and the subsequent chat snapshot that projects it.
      const save=h.store.save.bind(h.store)
      h.store.save=(chat,...args)=>{
        if(chat?.turns?.at(-1)?.items.some(i=>i.mcpTask?.status===phase.slice(4)))process.exit(73)
        return save(chat,...args)
      }
    }
    const model='synthetic/local'
    h.select(model,{kind:'compatible',url:'http://127.0.0.1:'+Number(port)+'/v1',model,context:16384})
    await h.launch('请用已经选择的 Atlas 插件执行 renderOne 一次，回复返回的编号。')
  }else if(phase==='continue'){
    await h.launch('继续，只回复上轮取回的插件编号，不要重复执行。',false)
  }else if(phase!=='open'){
    await h.check(phase)
  }
  appendFileSync(join(root,'runs.ndjson'),JSON.stringify({phase,...h.summary()})+'\n')
}finally{h.close()}
