import nacl from 'tweetnacl'
export const hex=b=>Array.from(b,n=>n.toString(16).padStart(2,'0')).join('')
export const random=()=>hex(nacl.randomBytes(32))
export function bytes(text){
  if(typeof text!=='string'||!/^[0-9a-f]{64}$/.test(text))throw Error('Invalid public key')
  return Uint8Array.from(text.match(/../g),v=>parseInt(v,16))
}
export function endpoint(secret=nacl.box.keyPair()){
  if(typeof secret==='string')secret=nacl.box.keyPair.fromSecretKey(bytes(secret))
  const pub=hex(secret.publicKey)
  return {pub,connect(peer,room,side,counters={}){
    const publicKey=bytes(peer)
    if(!nacl.scalarMult(secret.secretKey,publicKey).some(Boolean))throw Error('Invalid key')
    const key=nacl.box.before(publicKey,secret.secretKey)
    const tag=new TextEncoder().encode(room)
    const fingerprint=nacl.hash(new Uint8Array([...key,...tag]))
    const code=String(new DataView(fingerprint.buffer).getUint32(0)%1000000).padStart(6,'0')
    let {sent=0,received=0}=counters
    if(![sent,received].every(v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER-1e9))throw Error('Invalid counters')
    return {code,counters:()=>({sent,received}),seal(data){
      const nonce=nacl.randomBytes(24)
      const packet=new TextEncoder().encode(JSON.stringify([room,side,++sent,data]))
      const cipher=nacl.box.after(packet,nonce,key)
      // Keep large encrypted chunks in a single packed buffer. Spreading
      // each byte into a temporary JS array is costly on mobile devices.
      const frame=new Uint8Array(56+cipher.length)
      frame.set(secret.publicKey)
      frame.set(nonce,32)
      frame.set(cipher,56)
      return frame
    },open(packet){
      if(packet.length>256*1024||hex(packet.subarray(0,32))!==peer)throw Error('Invalid peer')
      const raw=nacl.box.open.after(packet.subarray(56),packet.subarray(32,56),key)
      if(!raw)throw Error('Invalid message')
      const [target,from,counter,data]=JSON.parse(new TextDecoder().decode(raw))
      if(target!==room||from!==(side==='phone'?'host':'phone')||!Number.isSafeInteger(counter)||counter<=received)throw Error('Stale message')
      received=counter
      return data
    }}
  }}
}
