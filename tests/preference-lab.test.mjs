import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {TrialBook} from '../tools/lookup-lab/preference.mjs'

const task={document:'daily',audience:'team',allowMemory:true,customFormat:false}
const authority=(project='island',epoch='a')=>()=>({project,epoch,permitted:true})

function location(t){
  const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'tc-rules-'))
  const file=path.join(root,'sample.sqlite')
  t.after(()=>{
    assert.equal(fs.realpathSync(file),file)
    fs.unlinkSync(file)
    fs.rmdirSync(root)
  })
  return file
}
test('no stored preference without the exact current preview and separate confirmation',()=>{
  const book=new TrialBook(':memory:',authority())
  try{
    assert.throws(()=>book.preview('publish'))
    const old=book.preview('completed-first'),sample=book.preview('next-first')
    assert.deepEqual(sample.cards.map(c=>c.state),['apply','skip','withdraw'])
    assert.equal(book.resolve(task),null)
    assert.throws(()=>book.confirm(old))
    assert.throws(()=>book.confirm({...sample}))
    assert.throws(()=>{sample.layout='publish'})
    const id=book.confirm(sample)
    assert.throws(()=>book.confirm(sample))
    assert.equal(book.resolve(task).revision,id)
    assert.deepEqual(book.resolve(task).labels,['下一步','已完成'])
    for(const delta of [{audience:'external'},{document:'incident'},{customFormat:true},{allowMemory:false},{allowMemory:undefined}]){
      assert.equal(book.resolve({...task,...delta}),null)
    }
  }finally{book.close()}
})
test('approved layout survives a restart in the same project only, no resurrection from an old preview',t=>{
  const file=location(t)
  const a=new TrialBook(file,authority()),b=new TrialBook(file,authority())
  try{
    const stale=b.preview('next-first')
    const id=a.confirm(a.preview('completed-first'))
    const current=b.preview('next-first')
    assert.equal(b.resolve(task).revision,id)
    const other=new TrialBook(file,authority('elsewhere'))
    try{assert.equal(other.resolve(task),null)}finally{other.close()}
    a.withdraw(id)
    assert.throws(()=>b.confirm(current))
    assert.throws(()=>b.confirm(stale))
    assert.throws(()=>b.withdraw(id))
    assert.equal(b.resolve(task),null)
  }finally{a.close();b.close()}
  const c=new TrialBook(file,authority())
  try{assert.equal(c.resolve(task),null)}finally{c.close()}
})
test('revocation during review and a new epoch both discard the previous authority',t=>{
  const file=location(t)
  let epoch='a'
  const a=new TrialBook(file,()=>authority('island',epoch)())
  try{
    a.confirm(a.preview('completed-first'))
    const draft=a.preview('next-first')
    epoch='b'
    assert.throws(()=>a.confirm(draft))
    assert.throws(()=>a.resolve(task))
  }finally{a.close()}
  const fresh=new TrialBook(file,authority('island','b'))
  try{assert.equal(fresh.resolve(task),null)}finally{fresh.close()}
})
