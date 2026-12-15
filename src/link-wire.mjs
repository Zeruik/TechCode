// Optional, inside the authenticated channel only. App versions are for
// display. The wire version is independent of a release or a permission.
export const wire=1
const label='[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
const address=new RegExp('^https://'+label+'\\.'+label+'\\.workers\\.dev$')
export function validRelay(value){
  return typeof value==='string'&&address.test(value)
}
export function peerInfo(info,prior){
  if(info===undefined&&!prior)return null // 2.x did not advertise metadata
  if(info?.wire!==wire||typeof info.app!=='string'||!/^\d{1,3}\.\d{1,3}\.\d{1,4}$/.test(info.app))throw Error('linkVersion')
  return {wire,app:info.app}
}
