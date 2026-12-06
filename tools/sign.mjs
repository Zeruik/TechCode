import fs from 'node:fs'
import {sign,createHash,createPrivateKey} from 'node:crypto'
import {payload,verifyRelease} from '../src/update.mjs'
import {version} from '../src/team.mjs'
const name='TechCode-'+version+'-x64-Setup.exe'
const hash=createHash('sha256').update(fs.readFileSync('out/'+name)).digest('hex')
const secret=Buffer.from(fs.readFileSync(0,'utf8').trim(),'base64')
const key=createPrivateKey({key:secret,type:'pkcs8',format:'der'})
secret.fill(0)
const signature=sign(null,payload(version,hash),key).toString('base64')
if(!verifyRelease(version,hash,signature))throw Error('Signing key mismatch')
fs.writeFileSync('out/'+name+'.sig',signature+'\n')
fs.writeFileSync('out/SHA256SUMS.txt',hash+'  '+name+'\n')
console.log('Publisher signature verified. SHA-256 '+hash)
