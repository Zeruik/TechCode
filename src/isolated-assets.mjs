import {app,session} from 'electron'
import fs from 'node:fs'
import path from 'node:path'

// Static resources only. Each task type has a separate in-memory partition.
export function isolatedAssets(name,origin,files){
  const resources=new Set(files)
  let isolated
  return function getSession(){
    if(isolated)return isolated
    const ses=session.fromPartition(name,{cache:false})
    ses.setPermissionCheckHandler(()=>false)
    ses.setPermissionRequestHandler((wc,perm,cb)=>cb(false))
    ses.on('will-download',event=>event.preventDefault())
    ses.webRequest.onBeforeRequest(({url},cb)=>cb({cancel:!url.startsWith(origin)||!resources.has(url.slice(origin.length))}))
    ses.protocol.handle('techcode',req=>{
      const name=req.url.slice(origin.length)
      if(req.method!=='GET'||!req.url.startsWith(origin)||!resources.has(name))return new Response(null,{status:404})
      return new Response(fs.readFileSync(path.join(app.getAppPath(),name)),{headers:{
        'content-type':name.endsWith('.html')?'text/html':'text/javascript',
        'x-content-type-options':'nosniff',
        'content-security-policy':"default-src 'none'; script-src 'self'; worker-src 'self'; object-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
      }})
    })
    isolated=ses
    return ses
  }
}
