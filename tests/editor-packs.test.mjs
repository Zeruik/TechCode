import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import {zipSync} from 'fflate'
import {EditorPacks,marketQuery,readThemes,cdn} from '../src/editor-packs.mjs'
const id='test.lights'
const content={colors:{'editor.background':'#1a1a28','editor.foreground':'url(https://example.org)','window.background':'#abcdef'},
  tokenColors:[{scope:['comment'],settings:{foreground:'#aa99dc'}}]}
const empty=Buffer.alloc(0)
function fixture(version='0.1.0',props={},theme=content,other={}){
  const manifest={publisher:'test',name:'lights',version,contributes:{themes:[{label:'Demo',uiTheme:'vs-dark',path:'./demo.json'}]},...props}
  const item={id,namespace:'test',name:'lights',version}
  const data=Buffer.from(zipSync({'extension/package.json':Buffer.from(JSON.stringify(manifest)),
    'extension/demo.json':Buffer.from(JSON.stringify(theme)),'extension/LICENSE.md':Buffer.from('test license'),...other}))
  const hash=createHash('sha256').update(data).digest('hex')
  return {item,data,hash}
}
test('Open VSX only gets explicit valid search strings, CDN restricted to HTTPS origin',()=>{
  assert.equal(marketQuery(' One Dark '),'One Dark')
  for(const q of ['sk-'+'1'.repeat(40),'user@example.org','D:\\file','a/b','https://test','ghp_x','x#y'])assert.throws(()=>marketQuery(q))
  assert(cdn('https://openvsx.eclipsecontent.org/sample'))
  for(const u of ['https://a@openvsx.eclipsecontent.org','http://openvsx.eclipsecontent.org','https://openvsx.eclipsecontent.org.evil.test'])assert(!cdn(u))
})
test('color-only, hash verified, bounded, no traversal or executable manifests',()=>{
  const read=({data,item,hash})=>readThemes(data,item,hash)
  const result=read(fixture())
  assert.deepEqual(result.palettes[0].colors,{'editor.background':'#1a1a28'})
  assert.deepEqual(result.palettes[0].rules,[{token:'comment',foreground:'aa99dc'}])
  assert.equal(result.notice,'test license')
  const bad=[{...fixture(),hash:'0'.repeat(64)},fixture('0.1.0',{publisher:'other'}),fixture('0.1.0',{main:'launch.js'}),
    fixture('0.1.0',{},content,{'../entry':empty}),fixture('0.1.0',{contributes:{themes:[{path:'../demo.json'}]}}),
    fixture('0.1.0',{browser:'exec'}),fixture('0.1.0',{}, {...content,include:'other'}),
    fixture('0.1.0',{}, {...content,note:'x'.repeat(1600000)})]
  for(const data of bad)assert.throws(()=>read(data))
})
test('review before changes, offline use, update to newer version preserves selection',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-packs-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  let f=fixture()
  const store=new EditorPacks(base,async route=>{
    if(route.startsWith('-/search'))return JSON.stringify({extensions:[f.item]})
    if(route.endsWith('latest'))return JSON.stringify(f.item)
    if(route.endsWith('sha256'))return f.hash
    if(route.endsWith('vsix'))return f.data
    assert.fail(route)
  })
  assert.equal((await store.search('demo'))[0].id,id)
  await assert.rejects(store.review({id:'bad/foo'}))
  assert.throws(()=>store.change({type:'install',token:'no'}))
  const v=await store.review({id})
  assert.equal(store.view().items.length,0)
  store.change({type:'install',id,token:v.token})
  store.change({type:'use',id,index:0,hash:v.hash})
  assert.equal(await store.review({id}),null)
  f=fixture('0.9.0',{}, {...content,colors:{'editor.background':'#221122'}})
  const next=await store.review({id})
  store.change({type:'install',id,token:next.token})
  assert.equal(new EditorPacks(base,null).view().theme.colors['editor.background'],'#221122')
  assert.throws(()=>store.change({type:'remove',id,hash:v.hash}))
  store.change({type:'remove',id,hash:f.hash})
  assert(!store.view().theme)
  assert.deepEqual(fs.readdirSync(base),['editor-packs.json'])
})
