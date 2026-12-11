// Interactive Windows regression. Run on a test desktop with Python and a packaged app.
import {_electron} from 'playwright-core'
import {mkdtempSync, mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const dir=mkdtempSync(path.join(tmpdir(),'techcode-caption-'))
mkdirSync(path.join(dir,'Project'))
const app=await _electron.launch({executablePath:path.resolve(process.argv[2]||'out/TechCode/TechCode.exe'),env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:dir,USERPROFILE:dir}})
const win=await app.firstWindow()
const a={app,win,button:name=>win.getByRole('button',{name,exact:true})}
const b=await app.browserWindow(win)
try{
 await b.evaluate(w=>{w.show();w.focus()})
 if(process.argv[3]==='code')await a.button('代码模式').click()
 if(process.argv[4]==='browser'){
 await a.button('TechCode 浏览器').click();const home=a.win.getByLabel('首页搜索');await home.fill('https://example.com');await home.press('Enter')
 }
 await a.win.waitForTimeout(1200)
 for(const [index,expected] of [[1,'max'],[1,'restore'],[0,'min'],[2,'close']]){
 const r=await a.win.locator('.winControls button').nth(index).boundingBox()
 const xy=await a.app.evaluate(({screen,BrowserWindow},r)=>{const w=BrowserWindow.getFocusedWindow();if(!w)throw Error('no focus');const b=w.getContentBounds(),z=w.webContents.getZoomFactor();return [screen.dipToScreenPoint({x:Math.round(b.x+z*(r.x+r.width/2)),y:Math.round(b.y+z*(r.y+r.height/2))}),w.getNativeWindowHandle().readUInt32LE(0)]},r)
 const hit=execFileSync('python',[fileURLToPath(new URL('./window-hit.py',import.meta.url)),String(xy[0].x),String(xy[0].y),String(xy[1])],{encoding:'utf8'}).trim();assert.equal(hit,'native hit 1',expected)
 await new Promise(r=>setTimeout(r,450))
 const st=await b.evaluate(w=>({max:w.isMaximized(),min:w.isMinimized(),visible:w.isVisible()})).catch(()=>({visible:false}))
 console.log(st)
 assert(expected==='max'?st.max:expected==='restore'?!st.max:expected==='min'?st.min:!st.visible)
 if(expected==='min')await b.evaluate(w=>{w.restore();w.focus()})
 }
}finally{await a.app.close().catch(()=>{})}
