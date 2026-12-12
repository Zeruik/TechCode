import {BrowserWindow,shell} from 'electron'
import {randomUUID} from 'node:crypto'
import {checkedUrl} from './web-actions.mjs'
import {privatePage,webOrigin,externalLogin,googleAuth,secureLink,popupRoute,canvaRegion} from './web-login-policy.mjs'

const deny={action:'deny'}
const manual='请手动登录或验证。'
const canceled='用户尚未完成登录。本轮停止浏览操作，不要重试或索要凭据。'
const external='用户已转到系统浏览器，登录状态不会传回内置浏览器。暂停任务，提醒用户登录后连接浏览器窗口，并在下一轮使用 Computer。'
const safe=url=>{try{checkedUrl(url);return true}catch{return false}}
const siteOf=t=>t.manual?.site||webOrigin(t.wc.getURL())||webOrigin(t.pending?.url)
export const webPrefs={sandbox:true,webSecurity:true,allowRunningInsecureContent:false,nodeIntegration:false,
  nodeIntegrationInSubFrames:false,nodeIntegrationInWorker:false,contextIsolation:true,webviewTag:false,devTools:false,spellcheck:false,disableDialogs:true}

export class WebHandoff{
  constructor(web){this.web=web}
  gesture(t){
    t.gesture=Date.now()
  }
  fresh(t){return Number.isFinite(t.gesture)&&Date.now()-t.gesture<4000}
  pause(t,kind,site=siteOf(t)){
    const w=this.web
    if(!w.tabs.includes(t))return
    clearTimeout(t.recordTimer)
    if(!t.manual||t.manual.kind!==kind||t.manual.site!==site){t.manual={kind,site,key:randomUUID()};t.generation++;t.snapshot=null}
    if(t===w.tab){
      w.changed();w.grant=null
      if(t.busy||t.waiting||this.fresh(t))w.notice('web-show')
      w.sync()
    }
  }
  view(t){
    const m=t.manual
    return m?{...m,canva:canvaRegion(m.site),external:externalLogin(m.site),waiting:!!t.waiting,popup:!!t.popup,
      resume:!t.popup&&!t.personal&&!!webOrigin(t.wc.getURL())&&!privatePage(t.wc.getURL())}:null
  }
  // A Google authorization cannot complete inside an embedded user-agent.
  // Never copy its URL, cookies, client data or redirect into another browser.
  google(t,direct=false){
    const origin=siteOf(t)
    // For an address-bar request, never send a prior, unrelated site to
    // the system browser. Only offer Google's fixed public home page.
    const site=direct||!origin||googleAuth(origin)?'https://www.google.com':origin
    this.pause(t,'google',site)
    if(t.popup){
      const p=t.popup
      setImmediate(()=>{if(!p.isDestroyed())p.destroy()})
    }
  }
  blocked(d){
    if(!['mainFrame','subFrame'].includes(d.resourceType)||!googleAuth(d.url))return false
    // Permit the site's static Sign in with Google button. Never authorize.
    const u=new URL(d.url)
    if(d.resourceType==='subFrame'&&/^\/gsi\/(button|iframe\/select|iframe\/status|transform|status)(\/|$)/.test(u.pathname))return false
    const t=this.web.tabs.find(t=>t.wc.id===d.webContentsId||t.popup?.webContents.id===d.webContentsId)
    if(t&&(d.resourceType==='mainFrame'||this.fresh(t)))this.google(t)
    return true
  }
  guard(t,wc,child=false){
    for(const event of ['will-frame-navigate','will-redirect'])wc.on(event,e=>{
      if(e.isMainFrame!==false&&googleAuth(e.url)){e.preventDefault();this.google(t);return}
      if(e.url==='about:blank')return
      if(!safe(e.url)||child&&e.url.startsWith('http:')&&webOrigin(e.url)!==siteOf(t)){
        e.preventDefault()
        if(child)this.pause(t,'blocked')
      }
    })
  }
  open(t,d){
    const w=this.web,s=siteOf(t)
    if(w.tab!==t||!s||w.clearing)return deny
    const upgraded=this.fresh(t)&&!t.manual&&!d.postBody&&!d.features&&(!d.frameName||d.frameName==='_blank')?secureLink(d.url):d.url
    if(upgraded!==d.url&&popupRoute({...d,url:upgraded},t.wc.getURL())==='tab'){
      if(w.tabs.length<16){t.gesture=0;w.create(t.personal);w.bar('open',{url:upgraded}).catch(()=>{})}
      return deny
    }
    const route=popupRoute(d,t.wc.getURL())
    if(route==='google'){this.google(t);return deny}
    if(route==='deny'||d.url&&d.url!=='about:blank'&&!safe(d.url)){
      if(this.fresh(t))this.pause(t,'blocked')
      return deny
    }
    if(t.popup||w.tabs.some(x=>x.popup))return deny
    const gesture=this.fresh(t),foreground=gesture&&w.win.isVisible()&&!w.win.isMinimized()
    if(!gesture&&Date.now()-(t.lastOpen||0)<15000)return deny
    t.lastOpen=Date.now()
    if(route==='tab'&&gesture&&!t.manual){
      t.gesture=0
      if(w.tabs.length>=16)return deny
      w.create(t.personal)
      w.bar('open',{url:d.url}).catch(()=>{})
      return deny
    }
    // Produce a real child with Chromium's original WebContents. Re-issuing
    // loadURL here would discard the opener, POST and postMessage channel.
    const webPreferences={...webPrefs,session:t.wc.session}
    const config={width:550,height:700,parent:w.win,center:true,show:false,
      title:'TechCode',frame:true,transparent:false,alwaysOnTop:false,fullscreen:false,
      fullscreenable:false,autoHideMenuBar:true,webPreferences}
    return {action:'allow',overrideBrowserWindowOptions:config,outlivesOpener:false,createWindow:options=>{
      const p=new BrowserWindow({...config,webContents:options.webContents})
      const wc=p.webContents
      t.popup=p
      p.removeMenu()
      wc.on('content-bounds-updated',event=>event.preventDefault())
      const caption=()=>{if(!p.isDestroyed())p.setTitle('TechCode · '+(webOrigin(wc.getURL())||'about:blank'))}
      p.on('page-title-updated',e=>e.preventDefault())
      wc.on('did-navigate',caption)
      wc.on('did-navigate-in-page',caption)
      wc.setWindowOpenHandler(({url})=>{if(googleAuth(url))this.google(t);return deny})
      this.guard(t,wc,true)
      wc.on('render-process-gone',()=>{if(!p.isDestroyed())p.destroy()})
      wc.on('did-fail-load',(_e,code,_d,_url,main)=>{
        if(main&&code!==-3&&t.manual?.kind==='popup')this.pause(t,'blocked')
      })
      p.on('closed',()=>{
        if(t.popup!==p)return
        t.popup=null
        if(t.manual?.kind==='popup')this.pause(t,'finished')
        else if(w.tab===t)w.sync()
      })
      this.pause(t,'popup',s);t.gesture=0
      caption()
      if(foreground)p.show()
      return wc
    }}
  }
  // The model only receives a generic outcome. Its old references and
  // site grant are invalid. A continuation requires a fresh read/approval.
  wait(t,c){
    if(c.timer||t.personal||t.waiting||!t.manual||t!==this.web.tab)throw Error(manual)
    if(t.manual.kind==='external')return external
    if(t.cancelTurn===c.id)throw Error(canceled)
    c.signal.throwIfAborted()
    return new Promise((resolve,reject)=>{
      const finish=message=>{
        clearTimeout(timer)
        c.signal.removeEventListener('abort',cancel)
        t.waiting=null
        if(message===canceled||message===external)t.cancelTurn=c.id
        this.web.sync()
        if(message===canceled)reject(Error(manual+' '+canceled))
        else resolve(message)
      }
      const cancel=()=>finish(canceled),timer=setTimeout(cancel,600000)
      t.waiting={finish,cancel}
      c.signal.addEventListener('abort',cancel,{once:true})
      this.web.notice('web-show')
    })
  }
  stop(t){
    t.waiting?.cancel()
    if(t.popup){const p=t.popup;t.popup=null;if(!p.isDestroyed())p.destroy()}
    t.manual=null
  }
  async action(t,kind,a){
    const w=this.web
    if(kind==='assist'){
      if(!webOrigin(t.wc.getURL()))throw Error(manual)
      if(!t.manual)this.pause(t,'manual')
      return true
    }
    const m=t.manual
    if(!m||m.key!==a.key||a.tab!==t.id)throw Error('请核对网站后重试。')
    if(kind==='personalLogin'){
      // Never transfer the current URL (it may contain an OAuth state or code),
      // page contents, cookies, a POST, or an automation grant between profiles.
      const url=externalLogin(m.site)
      if(t.personal||t.popup||t!==w.tab||!url||['google','external'].includes(m.kind))throw Error(manual)
      const fresh=w.create(true)
      this.stop(t)
      if(w.personalDefault===undefined)w.preferPersonal(true)
      return w.bar('open',{tab:fresh.id,url})
    }else if(kind==='showPopup'){
      if(!t.popup)throw Error(manual)
      t.popup.show()
    }else if(kind==='externalLogin'||kind==='canvaGlobal'){
      if(kind==='canvaGlobal'&&canvaRegion(m.site)!=='cn')throw Error(manual)
      const dest=kind==='canvaGlobal'?'https://www.canva.com':m.site
      const url=externalLogin(dest)
      if(!url||!w.win.isVisible()||!w.win.isFocused())throw Error('请核对网站后重试。')
      try{await shell.openExternal(url)}catch{throw Error('无法打开系统浏览器。')}
      if(t.manual!==m)return false
      t.waiting?.finish(external)
      this.stop(t)
      this.pause(t,'external',dest)
    }else if(kind==='resumeWeb'){
      if(!this.view(t).resume||w.pending||t.wc.isLoadingMainFrame()||!w.win.isVisible()||!w.win.isFocused())throw Error(manual)
      t.waiting?.finish('用户已交回内置浏览器。请重新读取当前网页核实登录结果，不能假定已登录。')
      t.manual=null
      w.changed();w.sync();w.record(t)
    }else if(kind==='dismissLogin'){this.stop(t);w.changed();w.sync()}
    else throw Error(manual)
    return true
  }
}
