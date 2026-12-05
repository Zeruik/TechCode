import fs from 'node:fs'
export async function capture(e,p,name){
  await p.waitForTimeout(180)
  const handle=await e.browserWindow(p)
  try{await handle.evaluate(async win=>{await win.webContents.capturePage()})}catch{}
  await p.waitForTimeout(120)
  let bytes
  for(let i=0;i<4&&!bytes;i++){
    try{
      bytes=await handle.evaluate(async win=>(await win.webContents.capturePage()).resize({width:win.getContentBounds().width,quality:'best'}).toPNG().toString('base64'))
    }catch{await p.waitForTimeout(130)}
  }
  if(bytes)fs.writeFileSync('qa/'+name+'.png',Buffer.from(bytes,'base64'))
  else await p.screenshot({path:'qa/'+name+'.png',scale:'css',timeout:8000})
}
