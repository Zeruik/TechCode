import {app,BrowserWindow} from 'electron'
import {createServer} from 'node:http'
import assert from 'node:assert/strict'
import {WebPanel} from '../src/browser.mjs'
app.whenReady().then(async()=>{
const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<title>草稿</title><input aria-label="标题"><button>保存草稿</button><output></output><script>window.ev=[];for(const k of ["pointerdown","pointerup","click"])document.addEventListener(k,e=>ev.push([k,e.clientX,e.clientY,e.target.tagName,e.isTrusted]),true);const out=document.querySelector("output"); out.textContent=sessionStorage.saved||"未保存";document.querySelector("button").onclick=e=>{if(e.isTrusted)out.textContent=sessionStorage.saved=document.querySelector("input").value}</script>')})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const win=new BrowserWindow({width:990,height:650,show:true})
await win.loadURL('data:text/html,<title>Browser regression</title>');win.show();win.focus();
const web=new WebPanel();web.bind(win)
const ctx={chatId:'test-chat',id:'test-turn',allowFull:()=>true,signal:AbortSignal.timeout(35000)}
const approve=async()=>{}
const go=(input,ask=approve)=>web.control(ctx,input,ask)
const url='http://127.0.0.1:'+server.address().port+'/same'
try{
 const ids=[]
 for(let i=0;i<3;i++)ids.push(JSON.parse(await go({op:'new',url})).tabId)
 const [a,b,c]=ids
 const listings=JSON.parse(await go({op:'tabs'}));assert.equal(listings.length,3)
 const snap=async tabId=>JSON.parse((await go({op:'read',tabId})).split('\n').slice(1).join('\n'))
 const sa=await snap(a),sb=await snap(b),sc=await snap(c)
 await assert.rejects(go({op:'fill',ref:sa.controls[0].ref,text:'串页',tabId:b}))
 let release,waiting
 const gate=new Promise(r=>release=r),started=new Promise(r=>waiting=r)
 let finishedA=false
 const pendingA=go({op:'fill',tabId:a,ref:sa.controls[0].ref,text:'资料-A'},async()=>{waiting();await gate}).then(()=>{finishedA=true})
 await started
 for(const id of [b,a,c,b])web.select(web.tabs.find(t=>t.id===id))
 await go({op:'fill',tabId:b,ref:sb.controls[0].ref,text:'排版-B'})
 const clickB=(await snap(b)).controls[1].ref
 await go({op:'click',tabId:b,ref:clickB})
 assert((await snap(b)).body.includes('排版-B'));assert.equal(finishedA,false)
 web.select(web.tabs.find(t=>t.id===c));await web.bar('open',{url:url+'?next'})
 await assert.rejects(go({op:'fill',tabId:c,ref:sc.controls[0].ref,text:'过期'}))
 release();await pendingA;await go({op:'click',tabId:a,ref:(await snap(a)).controls[1].ref})
 for(const [id,value] of [[a,'资料-A'],[b,'排版-B'],[c,'未保存']]){
   const t=web.tabs.find(t=>t.id===id);await t.wc.loadURL(t.wc.getURL());assert((await snap(id)).body.includes(value))
 }
 const batch=JSON.parse(await go({op:'parallel',actions:ids.map(tabId=>({op:'read',tabId}))}));assert(batch.every(r=>r.ok))
 await assert.rejects(web.control({...ctx,chatId:'unrelated'},{op:'read',tabId:b},approve))
 console.log('PASS same URL in three Chromium tabs; four foreground switches; B saved before A released; independent persisted values after reload; cross-tab and stale controls rejected; parallel snapshots; unrelated chat denied.')
}catch(e){console.error(e);for(const t of web.tabs)console.log(await t.wc.executeJavaScript('JSON.stringify([ev,innerWidth,innerHeight,document.body.innerText])'));process.exitCode=1}finally{web.close();win.destroy();server.closeAllConnections();server.close();app.exit(process.exitCode||0)}
})
