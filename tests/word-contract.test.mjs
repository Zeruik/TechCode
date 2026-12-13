import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,existsSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import sharp from 'sharp'
import {wordParagraphs} from '../src/word-reader.mjs'
import {createOffice} from '../src/create-office.mjs'
import {planWordBatches} from '../src/word-contract.mjs'
import {readWordDrafts,draftEditTarget,draftEditArgs,wordDraftReceipt,chapterOffset} from '../src/word-drafts.mjs'
import {readFigure} from '../src/word-figures.mjs'

const base='techcode-drafts/may/',a=base+'a.md',b=base+'b.md'
const listed=[a+' | 观察 | 1-2 | 4',b+' | 复核 | 3-4 | 4']
const first='# 观察\n第1段：**河流水位**\n第2段：水位变化\n- 备注\n'
const second='# 复核\n第3段：上游来水\n第4段：流速正常\n'
const hash=data=>createHash('sha256').update(data).digest('hex')
function fixture(t){
  const project=mkdtempSync(path.join(tmpdir(),'word-plan-'))
  t.after(()=>rmSync(project,{recursive:true,force:true}))
  mkdirSync(path.join(project,base),{recursive:true})
  const save=(file,value)=>writeFileSync(path.join(project,file),value)
  save(a,first)
  save(b,second)
  const c={project,signal:new AbortController().signal,mode:'review',enableWordSections:true,allowFull:()=>true}
  const file_path='文档.docx'
  const out=path.join(project,file_path)
  return {save,c,out,merge:(ask,sections=listed)=>createOffice(c,{file_path,sections},ask)}
}

test('A draft cannot carry a Markdown code fence into the next chapter or a completion receipt',t=>{
  const {c,save}=fixture(t)
  const marker=String.fromCharCode(96).repeat(3)
  for(const block of ['~~~md\ntext','~~~~\n~~~','~~~c\n~~~js',marker+'\n~~~']){
    save(a,first+block)
    assert.throws(()=>wordDraftReceipt(c,a),/未闭合/)
    assert.throws(()=>readWordDrafts(c,[a,b]),/a\.md.*未闭合/)
  }
  save(a,first+'~~~md\n### 示例\n~~~\n')
  assert.equal(readWordDrafts(c,listed).parts.length,2)
})

test('An incomplete scope produces actionable per-chapter errors; resume cannot overwrite verified drafts',async t=>{
  const {save,merge,out}=fixture(t)
  let asks=0
  const wrong=()=>{asks++}
  for(const [broken,expected] of [
    ['# 复核\n第4段：流速正常',/第 3 段/],
    [second.replace('4段','3段'),/第 4 段/],
    [second.replace('复核','其他'),/章标题/],
    [second.replace('上游来水','短'),/不足/],
    [second+'第5段：额外内容',/超出/]
  ]){
    save(b,broken)
    await assert.rejects(merge(wrong),e=>e.message.includes(b)&&!e.message.includes(a)&&expected.test(e.message))
    assert(!existsSync(out))
  }
  save(b,second)
  for(const sections of [[...listed].reverse(),[listed[0],b],[a+' | 观察 | 1-4 | 4',listed[1]],[listed[0]+' | ../x.png',listed[1]]])
    await assert.rejects(merge(wrong,sections))
  assert.equal(asks,0)
  await merge(async(_,patch,auto)=>{assert.equal(auto,false);assert.match(patch.after,/第 3–4 段/);asks++})
  assert.equal(asks,1)
  assert.deepEqual(wordParagraphs(out),['观察','第1段：河流水位','第2段：水位变化','• 备注','复核','第3段：上游来水','第4段：流速正常'])
  assert.equal(readFileSync(path.join(path.dirname(out),a),'utf8'),first)
  await assert.rejects(merge(wrong),/已存在/)
  assert.equal(asks,1)
})

test('UTF-8 batching keeps paragraph boundaries and never splits inside a code fence',()=>{
  const heading=i=>'# 第'+(i+1)+'章'
  const sentence='第001段：**水位**与前日读数持平。🌿'
  const lines=[sentence,'~~~md','中文','~~~',sentence,sentence]
  const limit=Buffer.byteLength(heading(0)+'\n'+sentence+'\n')
  const batches=planWordBatches(lines,{heading,limit})
  assert.equal(batches.length,4)
  assert.deepEqual(batches.map(x=>[x.start,x.end]),[[0,1],[1,4],[4,5],[5,6]])
  assert.deepEqual(batches.flatMap(b=>b.content.split('\n').slice(1,-1)),lines)
  assert.ok(batches.every(b=>b.bytes<=limit&&b.bytes===Buffer.byteLength(b.content)))
  assert.throws(()=>planWordBatches([sentence],{heading,limit:limit-1}),/无法安全分批/)
  assert.throws(()=>planWordBatches(['~~~','正文'],{heading}),/无法安全分批/)
  const long=Array.from({length:603},(_,i)=>'第'+(i+1)+'段：'+'湖岸林地。'.repeat(30))
  const large=planWordBatches(long,{heading})
  assert.ok(large.length>1&&large.every(b=>b.bytes<=120000))
  assert.deepEqual(large.flatMap(b=>b.content.split('\n').slice(1,-1)),long)
})

test('Figures are opt-in, non-executable and rechecked against approval; persisted file matches receipt',async t=>{
  const {c,out,save,merge}=fixture(t)
  const png=await sharp({create:{width:160,height:80,channels:3,background:'#104872'}}).png().toBuffer()
  const changed=await sharp({create:{width:80,height:80,channels:3,background:'#104872'}}).png().toBuffer()
  const withImage=[listed[0]+' | 说明.png',listed[1]]
  const file=base+'说明.png'
  save(file,png)
  assert.throws(()=>readFigure(Buffer.concat([png,Buffer.of(1)])),/PNG/)
  const malformed=Buffer.from(png);malformed[20]^=1
  assert.throws(()=>readFigure(malformed),/PNG/)
  assert.equal(readWordDrafts(c,listed).figures.length,0)
  let consent=0,written,verified
  c.officeWritten=x=>{written=x}
  c.wordVerified=n=>{verified=n}
  await assert.rejects(merge(()=>{consent++;save(file,changed)},withImage),/确认期间有变动/)
  assert.equal(written,undefined)
  assert(!existsSync(out))
  save(file,png)
  await merge(async(_,patch,auto)=>{
    assert(!auto);assert(patch.after.includes(hash(png)))
    consent++
  },withImage)
  assert.equal(consent,2)
  const data=readFileSync(out),parts=unzipSync(data)
  assert.equal(written.sha256,hash(data))
  assert.equal(verified,8)
  assert.ok(parts['word/media/Figure1.png'])
  assert.match(strFromU8(parts['word/document.xml']),/<wp:extent cx="1524000" cy="762000"/)
  assert.match(strFromU8(parts['word/_rels/document.xml.rels']),/Target="media\/Figure1.png"/)
  assert.match(strFromU8(parts['[Content_Types].xml']),/ContentType="image\/png"/)
  assert.equal(wordParagraphs(out)[2],'第1段：河流水位')
})

test('A targeted local chapter correction is bounded to a single ordinary relative file',()=>{
  const c={mode:'review',provider:'local',prompt:'请只修改 '+a+' 第 23 段中的一个词'}
  assert.equal(draftEditTarget(c),a)
  assert.equal(draftEditTarget({...c,prompt:'仅修改：'+a+'。'}),a)
  for(const changes of [{worker:{}},{plan:true},{timer:true},{goal:{}},{mediaInput:[{}]},{skills:[{}]},{mode:'read'},{provider:'openai'},
    {prompt:'读取 '+a},{prompt:'只改 ../'+a},{prompt:'只修改 '+a+' 和 '+b},{prompt:'只改 C:/'+a},{prompt:'不要只改 '+a},{prompt:'只修改 '+a+'.bak'},{prompt:'/分工 只改 '+a}])
    assert.equal(draftEditTarget({...c,...changes}),null)
  assert.deepEqual(draftEditArgs(a,'Read',{file_path:a,offset:20,limit:200}),{file_path:a,offset:20,limit:12})
  assert.throws(()=>draftEditArgs(a,'Edit',{file_path:b}))
  assert.throws(()=>draftEditArgs(a,'Edit',{file_path:a,replace_all:true}))
  assert.throws(()=>draftEditArgs(a,'Write',{file_path:a}))
})

test('A numbered paragraph is not a file line; explicit replacement preserves user wording',()=>{
  const c={provider:'local',mode:'review',prompt:'请只改 '+a+' 第313段的温度。'}
  const text='# 第一章\n第312段：桥梁\n第313段：低温\n第314段：上游'
  const args={file_path:a,offset:313}
  assert.equal(chapterOffset(c,args,text),2)
  assert.equal(chapterOffset(c,args,text+'\n第313段：重复'),null)
  assert.equal(chapterOffset(c,{...args,file_path:b},text),null)
  const request={file_path:a,old_string:'上游',new_string:'上游水域'}
  const direct={...c,prompt:'精确替换 '+JSON.stringify(request)}
  assert.equal(chapterOffset(direct,args,text),3)
  assert.deepEqual(draftEditArgs(a,'Edit',{file_path:a,old_string:'低温',new_string:'模型误抄'},direct),request)
  assert.throws(()=>draftEditArgs(a,'Edit',{file_path:b},direct))
})
