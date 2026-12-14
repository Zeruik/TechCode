// This renderer receives bytes from the already authorized Read operation.
// Its session has no cookies, network, file URLs, project paths or app bridge.
import {app,session,WebContentsView} from 'electron'
import fs from 'node:fs'
import path from 'node:path'

const origin='techcode://pdf/'
const entry=origin+'pdf-task.html'
let isolated
function readerSession(){
  if(isolated)return isolated
  const ses=session.fromPartition('isolated-pdf-reader',{cache:false})
  const resources=new Set(['pdf-task.html','pdf-task.js','pdf.js','worker-pdf.js'])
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
const errors={
  invalid:'无法解析 PDF。请检查文件是否损坏。',
  encrypted:'PDF 已加密。请在本地打开并提供允许读取的副本。',
  unreadable:'所选页未提取到文字。请检查扫描件或提供该页图像。',
  page:'页码超出这份 PDF 的范围。',
  size:'PDF 内容较长，请指定页码后分批读取。'
}

export function readPdf(data,page,signal){
  signal.throwIfAborted()
  const view=new WebContentsView({webPreferences:{
    session:readerSession(),preload:path.join(app.getAppPath(),'pdf-task-preload.cjs'),
    sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,
    backgroundThrottling:false,devTools:false,spellcheck:false
  }})
  const wc=view.webContents
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',e=>e.preventDefault())
  wc.on('will-attach-webview',e=>e.preventDefault())
  return new Promise((resolve,reject)=>{
    let finished=false
    const cancel=()=>finish(signal.reason||Error('读取已停止。'))
    const timeout=setTimeout(()=>finish(Error('读取 PDF 超时。请指定更小的文件或单页。')),25000)
    function finish(err,value){
      if(finished)return
      finished=true
      signal.removeEventListener('abort',cancel)
      clearTimeout(timeout)
      // This view has no parent window. Keep its owner alive in the timeout
      // closure until parsing finishes, or GC can destroy a still-loading page.
      if(!wc.isDestroyed())view.webContents.close()
      if(err)reject(err)
      else resolve(value)
    }
    signal.addEventListener('abort',cancel,{once:true})
    wc.once('destroyed',()=>finish(Error(errors.invalid)))
    wc.once('render-process-gone',()=>finish(Error(errors.invalid)))
    wc.ipc.once('document-text',(event,result)=>{
      if(event.senderFrame!==wc.mainFrame||wc.getURL()!==entry)return finish(Error(errors.invalid))
      if(result?.error||typeof result?.text!=='string'||result.text.length>130000)
        return finish(Object.assign(Error(Object.hasOwn(errors,result?.error)?errors[result.error]:errors.invalid),
          {pdfIssue:({size:'pages',page:'pages',unreadable:'text',encrypted:'encrypted'})[result?.error]}))
      finish(null,result.text)
    })
    wc.loadURL(entry).then(()=>{
      if(finished||wc.isDestroyed()||wc.getURL()!==entry)return
      // Bridge a single ArrayBuffer. Crossing contextBridge with a typed
      // array can otherwise copy millions of indexed properties. Never
      // include neighbouring bytes from a pooled Buffer or a subarray.
      const exact=data instanceof ArrayBuffer?data:
        data.buffer instanceof ArrayBuffer&&data.byteOffset===0&&data.byteLength===data.buffer.byteLength?
          data.buffer:Uint8Array.from(data).buffer
      wc.send('document-bytes',{data:exact,page})
    }).catch(()=>finish(Error(errors.invalid)))
  })
}
