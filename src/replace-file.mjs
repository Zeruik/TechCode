import fs from 'node:fs'

export function replaceFile(tmp,file){
  for(let attempt=0;;attempt++){
    try{fs.renameSync(tmp,file);return}
    catch(e){
      // A Windows scanner may hold a handle for a few milliseconds.
      // Never unlink the destination or overwrite its contents in place.
      if(process.platform!=='win32'||!['EPERM','EBUSY','EACCES'].includes(e.code)||attempt===5){
        try{fs.unlinkSync(tmp)}catch{}
        throw e
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,5*2**attempt)
    }
  }
}
