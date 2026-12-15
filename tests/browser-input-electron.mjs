// Run with the repository's Electron executable. Only a loopback draft,
// a hidden window and an isolated throwaway profile are used.
import {app,BrowserWindow} from 'electron'
import {createServer} from 'node:http'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {WebPanel} from '../src/browser.mjs'

const profile=mkdtempSync(join(tmpdir(),'tc-draft-'))
for(const key of ['userData','sessionData'])app.setPath(key,profile)
const server=createServer((req,res)=>{
  res.setHeader('content-type','text/html; charset=utf-8')
  res.end(`<!doctype html><style>input,button{display:block;width:80vw;height:50px}</style>
    <input aria-label="地址"><button>保存草稿</button><div id="mask" hidden style="position:absolute;inset:0">等待</div>
    <script>window.record=[];for(const k of ['input','click','pointerdown','pointerup'])
      document.addEventListener(k,e=>record.push([k,e.isTrusted]),true)</script>`)
})

app.whenReady().then(async()=>{
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  const win=new BrowserWindow({show:false,width:850,height:680})
  const web=new WebPanel()
  try{
    await win.loadURL('data:text/html,<title>Draft</title>')
    web.bind(win)
    const url='http://127.0.0.1:'+server.address().port+'/draft'
    const ctx={chatId:'qa',id:'turn',allowFull:()=>true,signal:AbortSignal.timeout(40000)}
    const go=(a,c=ctx)=>web.control(c,a,async()=>{})
    const tabId=JSON.parse(await go({op:'new',url})).tabId
    const wc=web.tabs.find(t=>t.id===tabId).wc
    web.layout({x:180,y:140,width:535,height:430})
    wc.setBackgroundThrottling(false)
    const execute=wc.executeJavaScriptInIsolatedWorld.bind(wc)
    let during
    // Deterministic gap after the visual target is ready, before any input.
    wc.executeJavaScriptInIsolatedWorld=async(...args)=>{
      const answer=await execute(...args)
      if(answer?.ready&&during){
        assert(!args[1][0].code.includes('观察点'))
        await during()
        during=null
      }
      return answer
    }
    for(const kind of ['fill','cover','change','stop','revoke','redirect','typing','click']){
      await wc.loadURL(url)
      const run=new AbortController()
      const read=await go({op:'read',tabId})
      const {controls}=JSON.parse(read.slice(read.indexOf('\n')+1))
      const script=js=>wc.executeJavaScript(js)
      const focused=['typing','redirect'].includes(kind)
      if(focused){
        wc.debugger.attach()
        await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true})
        assert(await script('document.hasFocus()'))
      }
      during=async()=>{
        if(kind==='stop')run.abort()
        if(kind==='revoke')web.revoke(ctx.chatId)
        if(kind==='cover')await script('document.querySelector("#mask").hidden=false')
        if(kind==='change')await script('document.querySelector("input").setAttribute("aria-label","其他")')
        if(kind==='redirect')await script('document.querySelector("input").onfocus=()=>{window.redirected=true;document.querySelector("button").focus()};true')
        if(kind==='typing'){
          await script('document.querySelector("input").focus()')
          await wc.debugger.sendCommand('Input.insertText',{text:'我的草稿'})
        }
      }
      const click=kind==='click'
      const pending=go({op:click?'click':'fill',ref:controls[click?1:0].ref,text:click?'':'观察点',tabId},{...ctx,signal:run.signal})
      if(click||kind==='fill')await pending
      else await assert.rejects(pending)
      assert.equal(during,null)
      const {value,record,redirected}=await script('({value:document.querySelector("input").value,record,redirected:!!window.redirected})')
      if(focused)wc.debugger.detach()
      assert.equal(redirected,kind==='redirect')
      assert.equal(value,kind==='fill'?'观察点':kind==='typing'?'我的草稿':'')
      assert.deepEqual(record,click?[['pointerdown',true],['pointerup',true],['click',true]]:value?[['input',kind==='typing']]:[],kind)
      console.log('PASS',kind)
    }
  }finally{
    web.close()
    win.destroy()
    server.closeAllConnections()
    server.close()
  }
}).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})
