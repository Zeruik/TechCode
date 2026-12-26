import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {diskImage} from '../tools/disk-image.mjs'

const diagnostic=stderr=>Object.assign(Error('DiskImages'),{stderr:Buffer.from(stderr)})
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-test-dmg-'))
  const file=path.join(dir,'setup.dmg')
  t.after(()=>{
    fs.rmSync(file,{force:true})
    assert.deepEqual(fs.readdirSync(dir),[])
    fs.rmdirSync(dir)
  })
  return file
}
test('a busy create can leave debris, a busy verification retries the same fresh image',async t=>{
  const file=fixture(t),delays=[],creations=[],checks=[]
  await diskImage('test package',file,args=>{
    assert.equal(fs.existsSync(file),false)
    const path=args.at(-1)
    if(args[0]==='create'){
      assert.equal(args[args.indexOf('-srcfolder')+1],'test package')
      creations.push(path)
      fs.writeFileSync(path,creations.length===1?'partial':'ready',{flag:'wx'})
      if(creations.length===1)throw diagnostic('hdiutil: create failed - Resource busy')
    }else{
      assert.equal(args[0],'verify')
      checks.push(path)
      assert.equal(fs.readFileSync(path,'utf8'),'ready')
      if(checks.length===1)throw diagnostic('Resource temporarily unavailable')
    }
  },ms=>delays.push(ms))
  assert.equal(creations.length,2)
  assert.notEqual(creations[0],creations[1])
  assert.deepEqual(checks,[creations[1],creations[1]])
  assert.deepEqual(delays,[1000,1000])
  assert.equal(fs.readFileSync(file,'utf8'),'ready')
})

test('disk image busy retries are bounded, validation and permission errors fail immediately',async t=>{
  const file=fixture(t)
  for(const msg of ['Resource busy','checksum mismatch','Permission denied']){
    for(const stage of ['create','verify']){
      const delays=[],calls=[]
      await assert.rejects(diskImage('media',file,args=>{
        calls.push(args[0])
        if(args[0]==='create')fs.writeFileSync(args.at(-1),'test')
        if(args[0]===stage)throw diagnostic(msg)
      },ms=>delays.push(ms)),/DiskImages/)
      assert.equal(fs.existsSync(file),false)
      assert.deepEqual(delays,msg==='Resource busy'?[1000,2000,4000,8000]:[])
      assert.equal(calls.filter(x=>x===stage).length,delays.length+1)
      if(stage==='verify')assert.equal(calls.filter(x=>x==='create').length,1)
    }
  }
})

test('an existing image and a competing output appearing during verification are both preserved',async t=>{
  const file=fixture(t)
  await assert.rejects(diskImage('media',file,args=>{
    if(args[0]==='create')fs.writeFileSync(args.at(-1),'candidate')
    if(args[0]==='verify')fs.writeFileSync(file,'other')
  }),{code:'EEXIST'})
  await assert.rejects(diskImage('media',file,()=>assert.fail('already exists')),/Refusing/)
  assert.equal(fs.readFileSync(file,'utf8'),'other')
})

test('a successful exit with an empty image does not proceed to verification or publication',async t=>{
  const file=fixture(t)
  await assert.rejects(diskImage('media',file,args=>{
    assert.equal(args[0],'create')
    fs.writeFileSync(args.at(-1),'')
  }),/No complete disk image/)
  assert.equal(fs.existsSync(file),false)
})
