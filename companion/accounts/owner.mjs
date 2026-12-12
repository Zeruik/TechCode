// Run on the owner's offline machine. Never put the secret in an online Worker.
import {writeFileSync} from 'node:fs'
import nacl from 'tweetnacl'
import {encode} from './box.mjs'
import {isAbsolute} from 'node:path'
const path=process.argv[2]
if(!path?.endsWith('.techcode-owner')||!isAbsolute(path))throw Error('请指定受保护的绝对路径，文件名以 .techcode-owner 结尾')
const pair=nacl.box.keyPair()
try {
  writeFileSync(path,encode(pair.secretKey),{flag:'wx',mode:0o600})
  console.log('OWNER_PUBLIC='+encode(pair.publicKey))
}finally{pair.secretKey.fill(0)}
