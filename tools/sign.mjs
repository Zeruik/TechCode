import fs from 'node:fs'
import {sign,createHash,createPrivateKey} from 'node:crypto'
import {filename,payload,verifyRelease} from '../src/update.mjs'
import {version} from '../src/team.mjs'
const secret=Buffer.from(fs.readFileSync(0,'utf8').trim(),'base64')
const key=createPrivateKey({key:secret,type:'pkcs8',format:'der'})
secret.fill(0)
const sums=[]
for(const id of ['x64',...process.argv.slice(2)]){
  const name=filename(version,id)
  const hash=createHash('sha256').update(fs.readFileSync('out/'+name)).digest('hex')
  const signature=sign(null,payload(version,hash,id),key).toString('base64')
  if(!verifyRelease(version,hash,signature,undefined,id))throw Error('Signing key mismatch')
  fs.writeFileSync('out/'+name+'.sig',signature+'\n')
  sums.push(hash+'  '+name)
  console.log('Publisher signature verified',name,hash)
}
fs.writeFileSync('out/SHA256SUMS.txt',sums.join('\n')+'\n')
