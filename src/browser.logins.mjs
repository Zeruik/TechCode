import {createHash} from 'node:crypto'
import path from 'node:path'
import {put,read} from './store.mjs'

export function loginSite(url){
  try{
    const u=new URL(url)
    if(u.protocol==='https:'&&!u.username&&!u.password)return u.origin
  }catch{}
  return ''
}
const hash=s=>createHash('sha256').update(s).digest('hex')
const valid=({user,password})=>typeof user==='string'&&user.trim()&&user.length<=320&&typeof password==='string'&&password&&password.length<=1024&&!/[\x00-\x1f]/.test(user+password)
const unavailable=()=>Error('无法安全保存或读取登录信息。')

export class WebLogins{
  constructor(dir,protect){this.file=path.join(dir,'web-logins.json');this.protect=protect;this.generation=0}
  async secure(){
    if(!await this.protect.isAsyncEncryptionAvailable()||process.platform==='linux'&&!/^(gnome_libsecret|kwallet[56]?|gnome_keyring)$/.test(this.protect.getSelectedStorageBackend?.()||''))throw unavailable()
  }
  has(origin){return !!origin&&!!read(this.file,{})[hash(origin)]}
  clear(origin){
    this.generation++
    const data=origin?read(this.file,{}):{}
    if(origin)delete data[hash(origin)]
    put(this.file,data)
  }
  async save(origin,{user,password},check){
    if(!origin||origin!==loginSite(origin)||!valid({user,password}))throw unavailable()
    const n=++this.generation
    await this.secure()
    const bytes=await this.protect.encryptStringAsync(JSON.stringify({origin,user,password}))
    if(n!==this.generation||!check())throw unavailable()
    put(this.file,{...read(this.file,{}),[hash(origin)]:bytes.toString('base64')})
  }
  async get(origin){
    try{
      const n=this.generation
      if(!origin||origin!==loginSite(origin))throw unavailable()
      await this.secure()
      const {result}=await this.protect.decryptStringAsync(Buffer.from(read(this.file,{})[hash(origin)],'base64'))
      const parsed=JSON.parse(result)
      if(n!==this.generation||parsed.origin!==origin||!valid(parsed))throw unavailable()
      return parsed
    }catch{throw unavailable()}
  }
}
// Called ONLY on a direct click in a personal tab. Never submit or inspect
// stored DOM values. Refuse ambiguous forms, frames and cross-origin actions.
export function fillLogin({origin,user,password}){
  if(origin!==location.origin||window!==top||!isSecureContext)return false
  const visible=e=>e.isConnected&&!e.disabled&&!e.readOnly&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})
  const fields=[...document.querySelectorAll('input[type=password]')].filter(visible)
  if(fields.length!==1)return false
  const field=fields[0],form=field.form
  if(!form||field.autocomplete==='new-password'||new URL(form.action||location.href).origin!==origin||form.method.toLowerCase()!=='post')return false
  const inputs=[...form.elements].filter(x=>x instanceof HTMLInputElement&&['text','email','tel'].includes(x.type)&&visible(x))
  if(inputs.length!==1||[...form.elements].some(e=>e.hasAttribute('formaction')||e.hasAttribute('formmethod')))return false
  const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
  set.call(inputs[0],user);set.call(field,password)
  for(const el of [inputs[0],field])for(const type of ['input','change'])el.dispatchEvent(new Event(type,{bubbles:true}))
  return true
}
