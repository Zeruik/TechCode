import nacl from 'tweetnacl'
export const encode = bytes => btoa(String.fromCharCode(...bytes))
const decode = text => Uint8Array.from(atob(text), c=>c.charCodeAt(0))
export const owner = secret => nacl.box.keyPair.fromSecretKey(decode(secret))
export function seal(profile, publicKey) {
  const session = nacl.box.keyPair()
  const nonce = crypto.getRandomValues(new Uint8Array(nacl.box.nonceLength))
  try {
    const cipher = nacl.box(new TextEncoder().encode(JSON.stringify(profile)), nonce, decode(publicKey), session.secretKey)
    return [session.publicKey, nonce, cipher].map(encode)
  } finally { session.secretKey.fill(0) }
}
export function open(record, secretKey) {
  const [sender, nonce, cipher] = record.map(decode)
  const result = nacl.box.open(cipher, nonce, sender, secretKey)
  if (!result) throw Error('无法验证资料')
  return JSON.parse(new TextDecoder().decode(result))
}
