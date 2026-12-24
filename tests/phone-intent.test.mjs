import test from 'node:test'
import assert from 'node:assert/strict'
import {automaticPhoneTurn} from '../src/phone-continuity.mjs'

const prior={companion:'phone',mode:'review'}
const send=(q,access='auto')=>automaticPhoneTurn(q,prior,access)
test('a request to inspect remains read-only before and after a no-write instruction',()=>{
 for(const q of [
  '别改动，帮我只看一下项目里的文件','不要修改，读取工作区的周报.docx','项目文件夹里都有什么？',
  '把项目的文件列给我看看，不许修改','你先看看项目里有啥，不用写入','我项目里的文件列表',
  '请查看工作区，不要做任何修改','帮我读一下报告.pdf，原件别动','只列出表格的标题，不要写',
  'Read a.txt, no changes','Do not modify the file. Just read it.','Show the list of files in my project',
  '我想知道当前项目里有哪些文件','列出项目里的图片','找一找项目里有没有 PDF','别动原件，打开文件看看',
  '帮我看看文件夹，别动里面的文件','告诉我报告.txt 的第一行，不做修改',
  'Show me the project. Don’t change the files.'
 ]){
   const t=send(q)
   assert.equal(t.chatOnly,false,q)
   assert.equal(t.limitToRead,true,q)
   assert.equal(t.mode,'read',q)
   assert.equal(t.lookup,undefined,q)
 }
})
test('a ban on reading files also applies at the end of the question',()=>{
 for(const q of [
  '看看这个项目，不要去读里面的文件','你有什么能力？不要读我的项目文件','不要查看任何文件，讲讲 Excel',
  '给我写一段文件管理的介绍，不用访问工作区','Help me organize a folder. Do not open my files.',
  '不要修改文件','别动项目里的文件','只告诉我怎样新建文件','别查项目，告诉我这个词是什么意思','PDF 有哪些优点？',
  '怎么创建一个文件？','How do I read an Excel file?','什么是项目文件？'
 ]){
   assert.equal(send(q).chatOnly,true,q)
 }
})
test('describing a change still asks for work scoped by the device and desktop',()=>{
 for(const q of [
  '读一下日记.txt，追加一行日期','列出目录里的文件并导出清单','打开项目，把原文另存为报告.docx',
  '给项目里写入一个发票列表.txt','每天早上八点在这个项目发上海天气','Read this file and save a separate revised copy.'
 ]){
   assert.equal(send(q).chatOnly,false,q)
   assert.equal(send(q).mode,'review',q)
   assert.equal(send(q,'read').mode,'read',q)
 }
})

test('a temporary desktop permit never overrides an explicit limit in the same turn',()=>{
  for (const q of ['禁止读取文件','Never access my project','不要看文件，不用打开任何文档']){
    const t=automaticPhoneTurn(q,prior,'ask',{permit:true})
    assert.equal(t.chatOnly,true,q)
  }
  assert.equal(automaticPhoneTurn('看看我的项目文件，别动原件',prior,'ask',{permit:true}).limitToRead,true)
})
