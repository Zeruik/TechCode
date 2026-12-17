import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const guides=['README.md','README.en.md','docs/quick-start.md','docs/companion-2.9.md']
const read=rel=>fs.readFileSync(path.resolve(root,rel),'utf8')
const slug=s=>s.trim().toLowerCase().replace(/<[^>]*>/g,'').replace(/[^\p{L}\p{M}\p{N} \-_]/gu,'').replaceAll(' ','-')

test('first installs use the verified download index and do not pin a superseded binary',()=>{
  for(const file of guides){
    const body=read(file)
    assert.match(body,/\]\(https:\/\/zeruik\.top\/#download\)/,file)
    assert.match(body,/\]\(https:\/\/github\.com\/Zeruik\/TechCode\/releases\/latest\)/,file)
    assert.doesNotMatch(body,/\/releases\/download\/|\bTechCode-\d+\.\d+\.\d+-\S+\.exe/i,file)
  }
})

test('both languages have a navigable walkthrough and every local link resolves',()=>{
  const check=new Set([...guides,'CHANGELOG.md','docs/review-3.0.md','docs/windows-controls.md','docs/handoff-3.1.md','docs/phone-queue.md','docs/private-link.md','docs/scheduled-weather.md'])
  const failures=[]
  for(const file of check){
    const body=read(file)
    for(const [,raw] of body.matchAll(/\]\(([^)\s]+)\)/g)){
      if(/^(https?:|mailto:)/.test(raw))continue
      const [name,hash]=decodeURIComponent(raw).split('#')
      const target=name?path.normalize(path.join(path.dirname(file),name)):file
      const abs=path.resolve(root,target)
      if(!abs.startsWith(root)||!fs.statSync(abs,{throwIfNoEntry:false})?.isFile()||
         !fs.readdirSync(path.dirname(abs)).includes(path.basename(abs))){
        failures.push(file+' -> '+raw)
        continue
      }
      if(!hash)continue
      const text=read(target)
      const heads=Array.from(text.matchAll(/^#+\s+(.+)$/gm),m=>slug(m[1]))
      if(!heads.includes(hash)&&!text.includes('id="'+hash+'"'))failures.push(file+' -> '+raw)
    }
  }
  assert.deepEqual(failures,[])
  for(const f of guides.slice(0,2))assert.match(read(f),/\]\(docs\/review-3\.0\.md[#)]/)
})

test('review illustrations are standalone WebP screenshots without metadata chunks',()=>{
  for(const name of ['desktop-select','android-diff','desktop-reopen']){
    const file=fs.readFileSync(path.join(root,'docs',name+'.webp'))
    assert.equal(file.toString('ascii',0,4),'RIFF')
    assert.equal(file.toString('ascii',8,12),'WEBP')
    assert.equal(file.readUInt32LE(4)+8,file.length)
    let i=12
    while(i<file.length){
      const tag=file.toString('ascii',i,i+4)
      assert.ok(['VP8 ','VP8X','VP8L','ALPH'].includes(tag),tag)
      const size=file.readUInt32LE(i+4)
      i+=8+size+(size%2)
    }
    assert.equal(i,file.length)
  }
})
