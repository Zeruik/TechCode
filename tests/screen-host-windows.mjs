// Run with Electron on an interactive Windows desktop. Only synthetic buttons receive input.
import {app,BrowserWindow} from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import {run} from './controls-windows.mjs'
import os from 'node:os'
const base=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-screen-test-'))
app.setPath('userData',base)
app.commandLine.appendSwitch('disable-background-networking')
// A closed log consumer must not open a blocking error dialog on the test desktop.
for(const stream of [process.stdout,process.stderr])stream.on('error',error=>{
  if(error.code!=='EPIPE')app.exit(1)
})
app.whenReady().then(async()=>{
  const host=new BrowserWindow({width:310,height:150,show:false})
  await host.loadURL('data:text/html,<title>TechCode QA</title>Skymouse test')
  process.argv.push('--screen')
  await run(base,false,host)
  app.exit(0)
}).catch(error=>{
  fs.writeFileSync(path.join(base,'failure.log'),error.message)
  app.exit(1)
})
