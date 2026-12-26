import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'

function run(args){
  execFileSync('hdiutil',args,{env:{...process.env,LC_ALL:'C'},stdio:['ignore','inherit','pipe']})
}

// DiskImages can briefly hold a device during create or immediately after it.
// A failed create may leave bytes behind. A failed verify must never turn into
// a second create. Only the exact file that passed verification becomes public.
export async function diskImage(media,out,invoke=run,pause=wait){
  if(fs.existsSync(out))throw Error('Refusing to replace an existing disk image')
  const temp=fs.mkdtempSync(path.join(path.dirname(out),'.techcode-dmg-'))
  const files=[]
  async function retry(operation){
    for(let i=0;;i++){
      try{return operation(i)}
      catch(e){
        if(i>=4||!/\bResource (?:temporarily unavailable|busy)\b/i.test(String(e.stderr)))throw e
        await pause(1000*2**i)
      }
    }
  }
  try{
    const image=await retry(i=>{
      const file=path.join(temp,'candidate-'+i+'.dmg')
      files.push(file)
      invoke(['create','-volname','TechCode','-srcfolder',media,'-format','UDZO',file])
      return file
    })
    const stat=fs.lstatSync(image)
    if(!stat.isFile()||!stat.size)throw Error('No complete disk image')
    await retry(()=>invoke(['verify',image]))
    fs.linkSync(image,out)
  }finally{
    for(const file of files)fs.rmSync(file,{force:true})
    fs.rmdirSync(temp)
  }
}
