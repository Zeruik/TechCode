// Isolated Inno Setup 7 lifecycle. Every mutable location (including HKCU)
// uses a new fixture ID. The test never launches TechCode or creates shortcuts.
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
if(process.platform!=='win32')throw Error('Windows and Inno Setup 7 required')
fs.mkdirSync('qa',{recursive:true})
const lab=fs.mkdtempSync(path.resolve('qa/installer-'))
const folder=path.join(lab,'Custom App'),key='TechCodeInstallerTest-'+randomUUID()
const reg='HKCU\\Software\\'+key
const code=fs.readFileSync('tools/desktop.iss','utf8')
const iscc=process.env.ISCC||path.join(process.env.LOCALAPPDATA,'Programs','Inno Setup 7','ISCC.exe')
function run(exe,args){
  const r=spawnSync(exe,args,{windowsHide:true,encoding:'utf8',timeout:90000})
  assert.equal(r.status,0,r.error?.message||r.stderr||r.stdout||exe)
}
function build(simulate){
  let src=code.replaceAll('local.techcode.desktop',key)
    .replaceAll('local.claudecodecodex.desktop',key+'-legacy')
    .replaceAll('Software\\TechABJ\\TechCode','Software\\'+key)
    .replaceAll('..\\assets\\',path.resolve('assets')+'\\')
    .replace(/^OutputDir=.*$/m,'OutputDir=.')
    .replace(/^OutputBaseFilename=.*$/m,'OutputBaseFilename=Fixture')
    .replaceAll("'E:\\TechCode'","'"+lab+"\\fallback'")
    .replaceAll("ExpandConstant('{localappdata}\\Programs\\TechCode')","'"+lab+"\\fallback'")
    .replace('#include "..\\build\\files.iss"','')
    .replace(/\[Icons\][\s\S]*?\[Code\]/,'[Code]')
    .replace(/  NewExe := ExpandConstant\([\s\S]*?end;\s*$/,'end;\n')
  if(simulate){
    // Drive the consented branch only in this stripped-down fixture.
    src=src.replace('if UninstallSilent then Exit;', 'ForgetProfile := True;')
      .replace(/  if CurUninstallStep = usUninstall then[\s\S]+?IDNO;/,'')
      .replace(/  if Failed then MsgBox[^\n]+/, '')
  }
  assert(!/Software\\TechABJ|local\.techcode\.desktop|local\.claudecodecodex\.desktop|\[Icons\]|\[Run\]|\{userdesktop\}|\{userprograms\}|\{localappdata\}|E:\\TechCode'|#include/.test(src))
  const script=path.join(lab,'fixture.iss')
  fs.writeFileSync(script,src)
  run(iscc,[script])
}
const shared=['/VERYSILENT','/NORESTART','/SUPPRESSMSGBOXES','/NOCLOSEAPPLICATIONS']
const write=(file,body='fixture')=>{
  const dest=path.join(folder,file)
  fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,body)
}
const exists=file=>fs.existsSync(path.join(folder,file))
function install(args=[]){
  run(path.join(lab,'Fixture.exe'),[...shared,...args])
  assert.ok(exists('agreement.txt'))
}
async function uninstall(){
  run(path.join(folder,'unins000.exe'),shared)
  for(let i=0;i<120&&exists('unins000.exe');i++)await wait(100)
  await wait(300)
  assert.ok(!exists('agreement.txt')&&!exists('unins000.exe'))
}
try{
  build(false)
  install(['/DIR='+folder])
  const chat='Data/chats/'+randomUUID()+'/'
  const ticket='Data/chats/.recycle/'+randomUUID()+'/'
  const data=[ticket+'entry.json',ticket+'records/chat.json','Data/chats/.recycle/auth','Data/chats/.recycle/'+'a'.repeat(64)+'.proof','Data/account-github.json','Data/account-google.json','Data/preferences.json','Data/vault.json','Data/web-logins.json',
    chat+'chat.json',chat+randomUUID()+'.jpeg',chat+randomUUID()+'.txt',
    'Data/timeline/'+'b'.repeat(64)+'/'+randomUUID()+'.gz',
    'Data/Partitions/techcode-personal/Network/Cookies']
  const keep=[chat+'notes.txt','Data/Local State','Data/signing.pem','Data/issuer.json','Data/chats/unknown/chat.json','Skills/custom/file','Project/demo/code','Chats/demo/code','Chats/demo/chat.json']
  write('Data/.techcode-data','TechCode\n')
  for(const name of [...data,...keep])write(name)
  fs.symlinkSync(path.join(folder,'Chats/demo'),path.join(folder,'Data/chats',randomUUID()),'junction')
  install()
  await uninstall()
  for(const name of [...data,...keep])assert.ok(exists(name),name)
  build(true)
  write('Data/publisher-ed25519.dpapi')
  install()
  await uninstall()
  for(const name of [...data,...keep,'Data/publisher-ed25519.dpapi'])assert.ok(exists(name),name)
  fs.renameSync(path.join(folder,'Data/publisher-ed25519.dpapi'),path.join(lab,'synthetic-publisher-fixture'))
  install()
  await uninstall()
  for(const name of keep)assert.ok(exists(name),name)
  for(const name of data)assert.ok(!exists(name),name)
  console.log('Silent upgrade, uninstall retention, custom path rediscovery, scoped opt-in cleanup and junction protection OK.')
}finally{
  if(exists('unins000.exe'))await uninstall()
  if(!spawnSync('reg.exe',['query',reg,'/reg:64'],{windowsHide:true}).status)run('reg.exe',['delete',reg,'/f','/reg:64'])
}
