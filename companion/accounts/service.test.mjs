import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPair,SignJWT} from 'jose'
import nacl from 'tweetnacl'
import {encode,open} from './box.mjs'
import {serve} from './service.mjs'
const {privateKey,publicKey}=await generateKeyPair('RS256')
const owner=nacl.box.keyPair()
const env={OWNER_PUBLIC:encode(owner.publicKey),INDEX_SECRET:encode(nacl.randomBytes(32)),ACCESS_ISSUER:'https://unit.cloudflareaccess.com',
  USER_AUD:'member',ADMIN_AUD:'admin',OTP_IDP_ID:'otp',OWNER_EMAIL:'owner@example.org',ORIGIN:'https://accounts.example.org'}
const rows=new Map()
const store=()=>({exists:k=>rows.has(k),save:(k,v)=>rows.set(k,v),remove:k=>rows.delete(k),list:()=>({records:[...rows.values()]})})
const sign=(email,aud,iat=Math.floor(Date.now()/1000))=>new SignJWT({type:'app',email})
  .setProtectedHeader({alg:'RS256'}).setIssuer(env.ACCESS_ISSUER).setAudience(aud).setIssuedAt(iat)
  .setExpirationTime('1h').setSubject('subject-'+email).sign(privateKey)
const user=await sign('one@example.org','member')
const admin=await sign(env.OWNER_EMAIL,'admin')
function request(path,token,method='GET',body,config=env,idp='otp',origin=env.ORIGIN){
  const req=new Request(env.ORIGIN+path,{method,body:JSON.stringify(body),headers:{
    origin,'CF-Access-Jwt-Assertion':token,'X-Techcode-Action':'profile','Content-Type':'application/json'}})
  return serve(req,config,store,{},()=>publicKey,async()=>Response.json({
    user_uuid:'subject-'+env.OWNER_EMAIL,email:env.OWNER_EMAIL,idp:{id:idp}}))
}
const profile={nickname:'test-name',address:'example',consent:'v1'}
const me='/me/profile',all='/admin/export'
test('closed without config and rejects missing, wrong, stale or forged Access credentials',async()=>{
  assert.equal((await request(me,user,'GET',undefined,{})).status,503)
  for(const t of ['',user,admin+'x',await sign('someone@example.org','admin'),await sign(env.OWNER_EMAIL,'admin',Math.floor(Date.now()/1000)-660)]){
    assert.equal((await request(all,t)).status,403)
  }
  assert.equal((await request(all,admin,'GET',undefined,env,'other')).status,403)
  assert.equal((await request(me,admin)).status,403)
})
test('consent, limits and CSRF precede any write',async()=>{
  for(const obj of [{...profile,consent:false},{...profile,nickname:'a'.repeat(2050)},{...profile,chat:'bad'}])
    assert.equal((await request(me,user,'PUT',obj)).status,400)
  assert.equal((await request(me,user,'PUT',profile,env,'otp','https://other.example.org')).status,403)
  assert.equal(rows.size,0)
})
test('only ciphertext at rest, only owner key opens, isolated update and delete',async()=>{
  assert.equal((await request(me,user,'PUT',profile)).status,204)
  assert.equal((await (await request(me,user)).json()).saved,true)
  const other=await sign('two@example.org','member')
  assert.equal((await (await request(me,other)).json()).saved,false)
  await request(me,other,'DELETE')
  assert.equal(rows.size,1)
  assert.doesNotMatch(JSON.stringify([...rows]),/test-name|example.org/)
  const [entry]=(await (await request(all,admin)).json()).records
  assert.throws(()=>open(entry,nacl.box.keyPair().secretKey))
  assert.equal(open(entry,owner.secretKey).nickname,profile.nickname)
  assert.throws(()=>open([entry[0],entry[1],entry[2].slice(4)],owner.secretKey))
  await request(me,user,'PUT',{...profile,nickname:'new'})
  assert.equal(rows.size,1)
  assert.notDeepEqual([...rows.values()][0],entry)
  assert.equal((await request(me,user,'DELETE')).status,204)
  assert.equal(rows.size,0)
})
