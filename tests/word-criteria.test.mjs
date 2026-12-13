import test from 'node:test'
import assert from 'node:assert/strict'
import {wordCriteria} from '../src/word-criteria.mjs'
const testPrompt='阅读 https://example.org/ 的网页标题，只读 PDF 第 2 页的编号。生成 Word，分两段写网页标题、网址与 PDF 编号。'
const related={mode:'review',prompt:testPrompt,pageReads:new Map()}
const target=()=>wordCriteria({...related,pageReads:new Map([['a',{name:'甲.pdf',text:'[PDF 2 / 3]\nRAIN-801'}]])})
const lines=['Field Studies https://example.org/','第 2 页 RAIN-801']
test('An exact report is checked against observed sources. The model cannot approve its own invented data',()=>{
  const doc=target()
  assert.throws(()=>doc.check(lines),/网页/)
  doc.observe('https://other.example/','Field Studies')
  assert.throws(()=>doc.check(lines),/网页/)
  doc.observe('https://example.org/','Field Studies')
  assert.throws(()=>doc.check([...lines,'extra']),/2 段/)
  assert.throws(()=>doc.check(['Untitled https://example.org/',lines[1]]),/标题/)
  assert.throws(()=>doc.check([lines[0],'编号未找到']),/编号/)
  assert.throws(()=>doc.check(['Field Studies',lines[1]]),/网址/)
  assert.throws(()=>doc.check([lines.join(' '),'核对完成']),/单独成段/)
  assert.doesNotThrow(()=>doc.check(lines))
})
test('Do not interpret unrelated numbers, quotations or approximate requests as strict report templates',()=>{
  for(const prompt of ['写一段话','生成 Word 文件','生成 Word 之前有哪些注意事项？','如果要生成 Word 怎么做？','暂时不要生成 Word','帮我润色 Word 正文','把网页标题整理成文字']){
    assert(!wordCriteria({...related,prompt}))
  }
  for(const prompt of ['生成 Word，把开头分两段，再写三个章节','生成 Word，分两段左右','生成 Word，分为 2 到 3 段','生成 Word，正文分两段，附加一个标题']){
    const q=wordCriteria({...related,prompt})
    assert(!q?.count)
  }
  assert.equal(wordCriteria({...related,prompt:'生成 Word 文件，全文分为 5 段。'}).count,5)
  assert(!wordCriteria({...related,plan:true}))
  assert(!wordCriteria({...related,mode:'read'}))
})
