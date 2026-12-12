// Network only. No pairing URL, host identity, private message, or old client
// is put into Cache Storage. Do not replay or queue writes on reconnection.
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
  const {request}=event
  if(request.method!=='GET'||request.mode!=='navigate'||request.url!==self.location.origin+'/')return
  event.respondWith(fetch(request,{cache:'no-store'}).catch(()=>new Response(
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TechCode · 离线</title><style>body{font:16px/1.75 system-ui;margin:0;padding:12vh 8vw;color:#312326;background:#fcf9f7}main{margin:auto;max-width:28rem}b{color:#c11a31}a{display:inline-block;background:#b31a2d;color:white;font-weight:600;padding:10px 22px;border-radius:14px;text-decoration:none}@media(prefers-color-scheme:dark){body{background:#171517;color:#fffbfa}b{color:#ff929c}}</style><main><b>TechCode</b><h1>手机暂时离线</h1><p>电脑上的任务可能仍在运行。恢复连接后，请先核对任务进度，再决定是否重新发送。</p><a href="/">重新连接</a></main></html>',
    {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}})))
})
