import test from 'node:test'
import assert from 'node:assert/strict'
import {assistNote} from '../src/assisted.mjs'
import {grantKey} from '../src/grants.mjs'
import {currentWall,wallpapers,validWall,wallLevel,wallAssets} from '../src/wallpapers.mjs'

test('local approvals cover small note changes only',()=>{
  const write=(name,after='Demo')=>assistNote('Write',name,{before:null,after})
  assert.equal(write('docs/笔记.md'),true)
  for(const name of ['.git/log.txt','AGENTS.md','rules/user.txt','cmakelists.txt','requirements-dev.txt','foo.js','../foo.txt','D:\\doc.md'])assert.equal(write(name),false,name)
  for(const text of ['# Title\n<script>','---\ntitle','![picture]','\x00','x'.repeat(8193),''])assert.equal(write('test.md',text),false)
  const edit=(tool,after)=>assistNote(tool,'readme.md',{before:'abcdefghij',after})
  assert.ok(edit('Edit','abcdefghXY'))
  assert.ok(!edit('Edit','XX'))
  assert.ok(!edit('Write','abcdefghij'))
  const chat={id:'a',provider:'local'},q={summary:'pwd',tool:'Bash'},turn={mode:'review',model:'fixture'}
  assert.notEqual(grantKey(chat,turn,q),grantKey(chat,{...turn,access:'assist'},q))
})
test('daily wallpaper samples each tile and rejects unknown assets',()=>{
  const unique=new Set(wallpapers.map((_,i)=>currentWall('daily',new Date(2026,11,27+i,23))))
  assert.equal(unique.size,wallpapers.length)
  assert.equal(currentWall('ridge'),'shanshui');assert.equal(currentWall('aurora'),'glacier');assert.equal(currentWall('tide'),'ocean')
  for(const id of unique)assert.equal(currentWall(id),id)
  assert.equal(currentWall(), 'off')
  assert.equal(wallLevel(undefined),60)
  assert.equal(validWall('../private'),false)
  assert.equal(wallAssets.size,32)
})
