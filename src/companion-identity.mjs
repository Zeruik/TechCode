import fs from 'node:fs'
import path from 'node:path'
import nacl from 'tweetnacl'
import {hex} from '../companion/channel.mjs'

// Separate from the app's release signing keys, model vault and per-session keys.
// Only the public half is needed by the relay deployment.
export function hostIdentity(dir,storage){
  if(!storage?.isEncryptionAvailable()||storage.getSelectedStorageBackend?.()==='basic_text')
    throw Error('系统安全存储不可用。')
  const name=path.join(dir,'companion.dpapi')
  const st=fs.lstatSync(name,{throwIfNoEntry:false})
  if(!st){
    const seed=Buffer.from(nacl.randomBytes(32)).toString('base64')
    fs.writeFileSync(name,storage.encryptString(seed),{flag:'wx',mode:0o600})
  }else if(!st.isFile()||st.nlink!==1||st.size>16384)throw Error('请核对手机接力的设备身份。')
  const pair=nacl.sign.keyPair.fromSeed(Buffer.from(storage.decryptString(fs.readFileSync(name)),'base64'))
  return {publicId:hex(pair.publicKey),ticket(origin,room,role,until){
    const label=role+'.'+room+'.'+until
    return label+'.'+Buffer.from(nacl.sign.detached(Buffer.from(origin+'/'+label),pair.secretKey)).toString('base64url')
  }}
}

// Temporary public-key identity only for this pairing. The signed room ID
// doubles as its verifier. Named relays still use the registered desktop key.
export function roomIdentity(seed){
  const pair=seed?nacl.sign.keyPair.fromSeed(Buffer.from(seed,'hex')):nacl.sign.keyPair()
  const publicId=hex(pair.publicKey)
  let released=false
  return {publicId,ticket(origin,room,role,until){
    if(released||room!==publicId||!['host','phone'].includes(role))throw Error('配对已失效。')
    const label=role+'.'+room+'.'+until
    const signature=nacl.sign.detached(Buffer.from(origin+'/'+label),pair.secretKey)
    return label+'.'+Buffer.from(signature).toString('base64url')
  },release(){
    released=true
    pair.secretKey.fill(0)
  }}
}
