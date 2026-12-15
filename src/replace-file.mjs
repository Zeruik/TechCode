import fs from 'node:fs'

export function renameWithRetry(tmp,file,before){
  for(let attempt=0;;attempt++){
    before?.()
    try{fs.renameSync(tmp,file);return}
    catch(e){
      // A Windows scanner may hold a handle for a few milliseconds.
      // Never unlink the destination or overwrite its contents in place.
      if(process.platform!=='win32'||!['EPERM','EBUSY','EACCES'].includes(e.code)||attempt===5)throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,5*2**attempt)
    }
  }
}

export function replaceFile(tmp,file){
  try{renameWithRetry(tmp,file)}
  catch(e){
    try{fs.unlinkSync(tmp)}catch{}
    throw e
  }
}
