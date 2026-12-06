import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import {Accounts,IdentityVault} from '../src/accounts.mjs'
import {accountCall} from '../src/account-tools.mjs'
import {githubDevice,githubFinish,googleConnect,googleCode,refreshMail,json,mailScope} from '../src/account-auth.mjs'
import {execute} from '../src/actions.mjs'
import {grantKey} from '../src/grants.mjs'

const controller=()=>new AbortController()
const gc='000000-'+('a'.repeat(32))+'.apps.googleusercontent.com'
const client='a'.repeat(20),opaque=randomBytes(30).toString('base64url')
const gh={verification_uri:'https://github.com/login/device',expires_in:900,interval:5,device_code:'0'.repeat(40),user_code:'AAAA-BBBB'}
const gt={access_token:opaque,token_type:'Bearer',scope:'read:user'}
const mail={token_type:'Bearer',access_token:opaque,scope:mailScope,expires_in:3600,refresh_token:opaque}
const name='mcp__techcode__'
const owner='alice'
function landing(u){
  return new Promise((resolve,reject)=>{
    const req=http.get(u,{agent:false},r=>{r.resume();r.on('end',()=>resolve(r.statusCode))})
    req.on('error',reject)
  })
}
test('GitHub polls the official device endpoint with client ID, honors backoff and rejects excess scopes or substituted login hosts',async()=>{
  const signal=controller().signal,requests=[],waits=[]
  const replies=[gh,{error:'authorization_pending'},{error:'slow_down',interval:12},gt,{login:owner}]
  const req=async(url,params)=>{requests.push([url,params]);return replies.shift()}
  const g=await githubDevice(client,signal,req)
  assert.deepEqual(requests[0][1].body,{client_id:client,scope:'read:user'})
  const data=await githubFinish(g,signal,req,async n=>waits.push(n))
  assert.equal(data.login,owner);assert.deepEqual(waits,[5000,5000,12000])
  assert.equal(requests.at(-1)[0],'https://api.github.com/user')
  await assert.rejects(githubFinish(g,signal,async()=>({...gt,scope:'repo,read:user'}),async()=>{}))
  await assert.rejects(githubDevice(client,signal,async()=>({...gh,verification_uri:'https://github.invalid'})))
  await assert.rejects(githubDevice('invalid-token',signal,()=>assert.fail()))
  await assert.rejects(json('https://unrelated.invalid/',{token:opaque}))
  await assert.rejects(json('https://api.github.com/users/alice/repos?type=owner&sort=updated&per_page=12',{token:opaque}))
})
test('A numeric ephemeral OAuth loopback accepts exactly one state-matched Google code and uses PKCE S256',async()=>{
  let challenge,uri,done
  const authorized=await googleCode(gc,async address=>{
    const url=new URL(address)
    assert.equal(url.origin,'https://accounts.google.com')
    const p=url.searchParams;challenge=p.get('code_challenge');uri=p.get('redirect_uri')
    assert.equal(p.get('code_challenge_method'),'S256')
    assert.equal(p.get('scope'),mailScope)
    assert.match(uri,/^http:\/\/127\.0\.0\.1:\d+\/$/)
    assert.equal(await landing(uri+'?code=test-code&state=wrong'),400)
    done=landing(uri+'?code=test-code&state='+p.get('state'))
    await done
  },AbortSignal.timeout(4000))
  assert.equal(await done,200)
  assert.equal(authorized.code,'test-code')
  assert.equal(authorized.redirect_uri,uri)
  assert.equal(createHash('sha256').update(authorized.code_verifier).digest('base64url'),challenge)
  const ac=controller()
  await assert.rejects(googleCode(gc,()=>ac.abort(),ac.signal))
})
test('Gmail accepts only metadata scope, never places client credentials in a browser URL, and refreshes only at the Google token endpoint',async()=>{
  const calls=[],signal=controller().signal
  const req=async(url,params)=>{calls.push([url,params]);return params.body?mail:{emailAddress:'demo@example.org'}}
  const grant=()=>({code:'synthetic-only',code_verifier:'x',redirect_uri:'http://127.0.0.1:3333/'})
  const row=await googleConnect(gc,'',null,signal,req,grant)
  assert.equal(row.login,'demo@example.org')
  assert((await refreshMail(row,signal,req)).expires>Date.now())
  assert.equal(calls[2][0],'https://oauth2.googleapis.com/token')
  assert.equal(calls[2][1].body.refresh_token,opaque)
  await assert.rejects(googleConnect(gc,'',null,signal,async()=>({...mail,scope:'https://mail.google.com/'}),grant))
  await assert.rejects(googleConnect(gc,'arbitrary-personal-secret',null,signal,req,()=>assert.fail()))
})
test('Identity vault requires OS encryption, binds provider and purpose, and never persists plaintext',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-vault-')),key=randomBytes(32)
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const protectedStore={
    isAsyncEncryptionAvailable:async()=>true,getSelectedStorageBackend:()=> 'gnome_libsecret',
    encryptStringAsync:async data=>{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,c.update(data),c.final(),c.getAuthTag()])},
    decryptStringAsync:async buf=>{const d=createDecipheriv('aes-256-gcm',key,buf.subarray(0,12));d.setAuthTag(buf.subarray(-16));return {result:Buffer.concat([d.update(buf.subarray(12,-16)),d.final()]).toString()}}
  }
  const vault=new IdentityVault(dir,protectedStore),data={method:'oauth',login:'demo@example.org',token:opaque,refresh:opaque}
  await vault.save('google',data,controller().signal)
  const raw=fs.readFileSync(vault.file('google'),'utf8')
  assert(!raw.includes('demo@example.org')&&!raw.includes(opaque))
  assert.deepEqual(await vault.get('google'),data)
  fs.copyFileSync(vault.file('google'),vault.file('github'))
  await assert.rejects(vault.get('github'))
  protectedStore.isAsyncEncryptionAvailable=async()=>false
  await assert.rejects(vault.save('google',data,controller().signal))
  vault.remove('google');assert(!vault.has('google'))
})
test('Ephemeral MCP reads only verified public repositories and issue titles, never body, email, credential or private records',async()=>{
  const signal=controller().signal,rows=[{name:'project',owner:{login:owner},visibility:'public',private:false},{name:'internal',owner:{login:owner},private:true}]
  const request=async(url,{token})=>{
    assert(!token)
    return url.includes('/issues?')?[{title:'UI glitch',number:1,body:'PRIVATE'},{title:'demo@example.org',number:2}]:rows
  }
  const id={login:owner,token:opaque}
  assert.deepEqual(JSON.parse(await accountCall(request,name+'github_repos',{},id,signal)),{names:['project']})
  const issues=JSON.parse(await accountCall(request,name+'github_issues',{repository:'project'},id,signal))
  assert.deepEqual(issues.titles,[{number:1,title:'UI glitch'}])
  await assert.rejects(accountCall(request,name+'github_issues',{repository:'internal'},id,signal))
  await assert.rejects(accountCall(request,name+'github_issues',{repository:'../other'},id,signal))
})
test('Each lead MCP read asks even in full mode, disables global grants and rechecks unlinking',async()=>{
  const row={method:'oauth',login:'demo@example.org',token:opaque,expires:Date.now()+3600000}
  let active=true,reads=0,confirmations=0
  const vault={has:id=>active&&id==='google',get:async()=>row,remove:()=>{active=false}}
  const accounts=new Accounts({vault,request:async(url,{token})=>{assert.equal(token,opaque);reads++;return {messagesTotal:33,messagesUnread:7,emailAddress:row.login}}})
  const call={name:name+'gmail_counts',input:{}}
  const c={accountMCP:accounts,mode:'review',signal:controller().signal,allowFull:()=>true,allowExpanded:()=>true,announce(){},auto:assert.fail,confirm:q=>{
    confirmations++;assert.equal(q.account,row.login);assert(!q.summary.includes(row.login))
    assert.equal(grantKey({id:'id',provider:'openai'},{mode:'review',access:'full',model:'fixture'},{tool:call.name,...q}),null)
    return true}}
  assert.equal(accounts.tools().length,1)
  await assert.rejects(execute({...c,confirm:()=>false},call))
  for(const p of [{timer:true},{worker:true},{mode:'read'},{plan:true}])await assert.rejects(execute({...c,...p},call))
  await assert.rejects(execute(c,{...call,input:{headers:true}}));assert.equal(reads,0)
  for(let i=0;i<2;i++)assert.deepEqual(JSON.parse(await execute(c,call)),{total:33,unread:7})
  assert.equal(confirmations,2)
  await assert.rejects(execute({...c,confirm:()=>{accounts.disconnect('google',true);return true}},call))
  assert.equal(reads,2);assert(!accounts.tools().length)
})
