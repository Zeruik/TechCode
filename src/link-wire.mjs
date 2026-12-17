// Optional, inside the authenticated channel only. App versions are for
// display. The wire version is independent of a release or a permission.
export const wire=1
const label='[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
const address=new RegExp('^https://'+label+'\\.'+label+'\\.workers\\.dev$')
// No endpoints are inferred from chat text, redirected links or raw IPs.
// Only explicitly named TLS gateways and private machine names are eligible.
const tail=new RegExp('^https://'+label+'\\.'+label+'\\.ts\\.net$')
const named=new RegExp('^https://tc-link(?:\\.'+label+'){1,4}\\.[a-z]{2,24}$')
export function privateRelay(value){
  return typeof value==='string'&&value.length<220&&!/\s|\.workers\.|\.ts\.net\.|\.local$|\.localhost$/u.test(value)&&
    (tail.test(value)||!value.endsWith('.ts.net')&&named.test(value))&&!value.includes('.xn--')
}
export function validRelay(value){
  return typeof value==='string'&&value.length<220&&!/\s/u.test(value)&&(address.test(value)||privateRelay(value))
}
export function peerInfo(info,prior){
  if(info===undefined&&!prior)return null // 2.x did not advertise metadata
  if(info?.wire!==wire||typeof info.app!=='string'||!/^\d{1,3}\.\d{1,3}\.\d{1,4}$/.test(info.app))throw Error('linkVersion')
  return {wire,app:info.app}
}
