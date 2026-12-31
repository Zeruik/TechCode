import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {programFiles,reviewUpgrade} from '../tools/review-windows-upgrade.mjs'

const changed=['TechCode.exe','NOTICE.txt','resources/app.asar','resources/Skymouse.exe']
function fixture(t){
  const parent=fs.realpathSync(os.tmpdir())
  const base=fs.mkdtempSync(path.join(parent,'tc-qa-inventory-'))
  t.after(()=>{
    assert.equal(path.dirname(base),parent)
    assert.match(path.basename(base),/^tc-qa-inventory-[a-z0-9]+$/i)
    fs.rmSync(base,{recursive:true,force:true})
  })
  const before=path.join(base,'before'),next=path.join(base,'next'),after=path.join(base,'copy')
  const program=(root,name)=>path.join(root,'out','TechCode',name)
  for(const root of [before,next]){
    fs.mkdirSync(path.join(root,'build'),{recursive:true})
    const version=root===before?'3.2.4':'3.2.5'
    fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({productName:'TechCode',version}))
    const files=[],rollback=[]
    for(const name of programFiles){
      const rel=name.replaceAll('/','\\')
      const source='..\\out\\TechCode\\'+rel
      const subdir=rel.includes('\\')?'\\'+rel.slice(0,rel.lastIndexOf('\\')):''
      files.push('Source: "'+source+'"; DestDir: "{app}'+subdir+'"; Flags: ignoreversion')
      rollback.push('  if not SaveProgramFile(\''+rel+'\', \'{#GetSHA256OfFile("'+source+'")}\') then Exit;')
      fs.mkdirSync(path.dirname(program(root,name)),{recursive:true})
      const content=name==='NOTICE.txt'?'https://github.com/Zeruik/TechCode/tree/v'+version+'\n':
        root===next&&changed.includes(name)?'new':'old'
      fs.writeFileSync(program(root,name),content)
    }
    fs.writeFileSync(path.join(root,'build/files.iss'),files.join('\r\n')+'\r\n')
    fs.writeFileSync(path.join(root,'build/rollback.iss'),rollback.join('\n')+'\n')
  }
  fs.cpSync(program(before,''),after,{recursive:true})
  return {before,next,after}
}

test('plan checks bytes, then rollback and upgrade distinguish all 16 four-file combinations',t=>{
  const {before,next,after}=fixture(t)
  const plan=reviewUpgrade(before,next)
  assert.equal(plan.files,37)
  assert.equal(plan.unchanged,33)
  assert.equal(plan.backupBytes,9+fs.statSync(path.join(after,'NOTICE.txt')).size)
  assert.equal(plan.oldVersion,'3.2.4')
  assert.equal(plan.newVersion,'3.2.5')
  assert.deepEqual(plan.changes.map(c=>c.name),changed)
  assert.notEqual(plan.oldDigest,plan.newDigest)
  assert.ok(!('filesMatch' in plan))
  for(let mask=0;mask<16;mask++){
    const isNew=i=>Boolean(mask&(1<<i))
    changed.forEach((name,i)=>fs.copyFileSync(path.join(isNew(i)?next:before,'out/TechCode',name),path.join(after,name)))
    for(const mode of ['rollback','upgrade']){
      const result=reviewUpgrade(before,next,mode,after)
      const expected=changed.filter((_,i)=>isNew(i)===(mode==='rollback'))
      assert.deepEqual(result.mismatches,expected.map(name=>({name,found:mode==='rollback'?'still-new':'still-old'})))
      assert.equal(result.filesMatch,expected.length===0)
      assert.equal(result.actualDigest===(mode==='rollback'?plan.oldDigest:plan.newDigest),result.filesMatch)
    }
  }
})

test('missing, modified and normally unchanged program files are called out without overwriting or reporting private data',t=>{
  const {before,next,after}=fixture(t)
  fs.unlinkSync(path.join(after,'TechCode.exe'))
  fs.writeFileSync(path.join(after,'resources/app.asar'),'manual-edit')
  fs.writeFileSync(path.join(after,'LICENSE'),'other')
  fs.mkdirSync(path.join(after,'Data'))
  fs.writeFileSync(path.join(after,'Data/draft.txt'),'synthetic-private')
  const result=reviewUpgrade(before,next,'rollback',after)
  assert.equal(result.filesMatch,false)
  assert.deepEqual(result.mismatches,[
    {name:'TechCode.exe',found:'missing'},
    {name:'LICENSE',found:'other-bytes'},
    {name:'resources/app.asar',found:'other-bytes'}
  ])
  assert.equal(fs.existsSync(path.join(after,'TechCode.exe')),false)
  assert.equal(fs.readFileSync(path.join(after,'resources/app.asar'),'utf8'),'manual-edit')
  assert.equal(fs.readFileSync(path.join(after,'Data/draft.txt'),'utf8'),'synthetic-private')
  assert.doesNotMatch(JSON.stringify(result),/manual-edit|draft\.txt|synthetic-private|tc-qa-inventory-/)
})

test('wrong backup source, wrong destination or dropping both list entries blocks a plan',t=>{
  const {before,next}=fixture(t)
  const rollback=path.join(next,'build/rollback.iss'),files=path.join(next,'build/files.iss')
  const source=fs.readFileSync(rollback,'utf8'),dest=fs.readFileSync(files,'utf8')
  fs.writeFileSync(rollback,source.replace('TechCode.exe")','wrong.exe")'))
  assert.throws(()=>reviewUpgrade(before,next),/rollback entry 1/)
  fs.writeFileSync(rollback,source)
  fs.writeFileSync(files,dest.replace('{app}\\locales','{app}'))
  assert.throws(()=>reviewUpgrade(before,next),/install entry 20/)
  fs.writeFileSync(files,dest.slice(dest.indexOf('\n')+1))
  fs.writeFileSync(rollback,source.slice(source.indexOf('\n')+1))
  assert.throws(()=>reviewUpgrade(before,next),/file count/)
})

test('incomplete and self-referential QA inputs never pass, interruption produces no partial report',t=>{
  const {before,next,after}=fixture(t)
  assert.throws(()=>reviewUpgrade(before,next,'upgrade',path.join(next,'out/TechCode')),/independent/)
  assert.throws(()=>reviewUpgrade(before,before),/independent/)
  assert.throws(()=>reviewUpgrade(next,before),/newer candidate/)
  let calls=0
  assert.throws(()=>reviewUpgrade(before,next,'rollback',after,()=>{
    if(++calls===4)throw new Error('paused')
  }),/paused/)
  fs.writeFileSync(path.join(before,'out/TechCode/TechCode.exe'),'')
  assert.throws(()=>reviewUpgrade(before,next),/empty reference/)
  fs.copyFileSync(path.join(after,'NOTICE.txt'),path.join(next,'out/TechCode/NOTICE.txt'))
  assert.throws(()=>reviewUpgrade(before,next),/notices do not match/)
})
