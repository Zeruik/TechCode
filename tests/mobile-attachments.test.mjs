import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {utils,write} from 'cfb'
import {unzipSync,zipSync,strToU8,strFromU8} from 'fflate'
import {PhoneUploads,chunkSize,byteLimit} from '../src/mobile-attachments.mjs'
import {makeOffice} from '../src/create-office.mjs'
import {runAgent} from '../src/framework.mjs'
import {TaskPort} from '../src/task-port.mjs'

const scope=()=>({v:1,device:'bound',project:'p',thread:'t',turn:'one',revision:'current',id:randomUUID()})
function pieces(name,kind,bytes){
  const encoded=bytes.toString('base64'),entry={...scope(),name,kind,bytes:bytes.length,...(name.endsWith('.pdf')?{pdfScope:'2'}:{})}
  return Array.from({length:Math.ceil(encoded.length/chunkSize)},(_,index)=>({...entry,index,chunk:encoded.slice(index*chunkSize,(index+1)*chunkSize)}))
}
test('attachment content is ordered, bounded, scoped, ephemeral and consumed once',async()=>{
  const u=new PhoneUploads(),raw=Buffer.from('正文 1234 '.repeat(1800))
  const [first,second]=pieces('原件.md','text',raw)
  await assert.rejects(u.add(second))
  assert.deepEqual(await u.add(first),{next:1})
  for(const key of ['device','project','thread','turn','revision','id','name','kind','bytes'])
    await assert.rejects(u.add({...second,[key]:'other'}))
  assert.throws(()=>u.take(first))
  const end=await u.add(second)
  assert.match(end.upload,/^[a-f0-9]{64}$/)
  for(const key of ['device','project','thread','turn','revision','id','upload'])
    assert.throws(()=>u.take({...first,...end,[key]:'other'}))
  assert.deepEqual(u.take({...first,...end}),[{name:first.name,text:raw.toString()}])
  assert.throws(()=>u.take({...first,...end}))
  await u.add(first)
  u.cancel(first)
  await assert.rejects(u.add(second))
})
test('phone document extraction reads DOCX and uses the isolated desktop PDF reader',async()=>{
  const u=new PhoneUploads((bytes,page,signal)=>{
    assert(!signal.aborted)
    assert.equal(Buffer.from(bytes).toString(),'%PDF-fixture')
    return '[PDF 2 / 2]\n梨花'
  })
  const doc=Buffer.from(makeOffice({file_path:'draft.docx',paragraphs:['第一段','第二段']}).bytes)
  for(const [name,bytes,match] of [['文档.docx',doc,/第一段\n第二段/],['文档.pdf',Buffer.from('%PDF-fixture'),/梨花/]]){
    const [entry]=pieces(name,'document',bytes)
    const {upload}=await u.add(entry)
    const [media]=u.take({...entry,upload})
    assert.match(media.text,match)
    assert(!media.raw)
    if(name.endsWith('.pdf'))assert.match(media.pdfHash,/^[a-f0-9]{64}$/)
  }
})
test('reject paths, secrets, invalid UTF8, corrupt PDF, invalid image and oversize',async()=>{
  const u=new PhoneUploads()
  for(const [name,bytes,kind='text'] of [['x.txt',Buffer.from([255,255])],['x.docx','bad','document'],['x.jpg','bad','image'],['x.pdf','bad','document'],['x.md','Bearer '+'q'.repeat(19)]]){
    const [p]=pieces(name,kind,Buffer.from(bytes))
    assert.deepEqual(await u.add(p),{issue:'unreadable'})
    assert(!u.file)
  }
  const [p]=pieces('ok.md','text',Buffer.from('valid'))
  for(const changes of [{name:'../x.md'},{name:'.env.txt'},{name:'test.exe'},{bytes:byteLimit+1},{index:-1},{id:'bad'}])
    await assert.rejects(u.add({...p,...changes}))
})
test('standalone conversations and normal projects sharing a directory have distinct scopes',()=>{
  const root='/example',normal={id:'a',project:root,turns:[{id:'t'}]},other={...normal,id:'b',standalone:true}
  const history=new Map([['a',normal],['b',other]])
  const store={prefs:{projects:[root]},history,get:id=>history.get(id)},jobs={get:()=>null}
  const init={store,jobs,root,valid:()=>true,device:'d',ledger:{id:'test'}}
  const p=new TaskPort(init),s=new TaskPort({...init,allowStandalone:true})
  const list=port=>port.handle({op:'thread.list',device:'d',v:1}).rows.map(r=>r.id)
  assert.notEqual(p.project,s.project)
  assert.deepEqual(list(p),['a'])
  assert.deepEqual(list(s),['b'])
  for(const [port,thread] of [[p,'b'],[s,'a']])
    assert.throws(()=>port.handle({op:'thread.history',device:'d',v:1,project:port.project,thread}))
  store.prefs.projects=[]
  assert.throws(()=>list(p))
  assert.deepEqual(list(s),['b'])
  s.valid=()=>false
  assert.throws(()=>list(s))
})
test('mobile pure chat excludes project, tool receipts and plugins and rejects unsolicited tool calls',async()=>{
  for(const rogue of [false,true]){
    const prompt=rogue?'/分工 写文件':'/联网 给我解释这篇文档'
    const requests=[],events=[]
    const result=runAgent({chatOnly:true,mode:'review',project:'hidden-project',prompt,
      team:{enabled:true},skills:[{name:'hidden-skill'}],memory:'hidden-memory',chatMemory:'hidden-chat',
      turns:[{prompt:'early message',items:[{kind:'tool',summary:'hidden-receipt',done:true,patch:{after:'secret'}},{kind:'text',content:'prior answer'}]},{prompt,items:[]}],
      mediaInput:[{name:'note.md',text:'selected reference'}],controller:new AbortController(),
      provider:'openai',model:'gpt-6.2-astra',key:'sk-'+'Q'.repeat(40),effort:'high',emit:e=>events.push(e),
      request:async(_url,{body})=>{
        requests.push(body)
        const output=rogue?[{type:'function_call',name:'Write',call_id:'fixture',arguments:'{}'}]:
          [{type:'message',role:'assistant',content:[{type:'output_text',text:'response'}]}]
        return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
      }})
    if(rogue)await assert.rejects(result,/纯聊天/)
    else await result
    assert.equal(requests.length,1)
    assert.equal(JSON.parse(requests[0]).tools?.length||0,0)
    assert.match(requests[0],/selected reference/)
    assert.match(requests[0],/prior answer/)
    assert.doesNotMatch(requests[0],/hidden-/)
    assert(!events.some(e=>e.type==='tool'))
  }
})

const upload=async(name,bytes,kind='document',reader)=>{
  const u=new PhoneUploads(reader)
  let end,last
  for(const part of pieces(name,kind,Buffer.from(bytes))){
    last=part;end=await u.add(part)
    if(end.issue)throw Error(end.issue)
  }
  assert.ok(!u.file.content)
  const [result]=u.take({...last,...end})
  assert.equal(result.raw,undefined)
  assert.equal(result.image,undefined)
  return result
}
function ole(streams){
  const f=utils.cfb_new()
  for(const [key,b] of Object.entries(streams))utils.cfb_add(f,'/'+key,b)
  return write(f,{type:'buffer'})
}
function docFixture(){
  // CFB Word 97 main story, one UTF-16 text piece followed by out-of-story data.
  const b=Buffer.alloc(4096),table=Buffer.alloc(4096),body='风铃验收\r第二段\r'
  b.writeUInt16LE(0xa5ec,0);b.writeUInt16LE(0xc1,2)
  b.writeUInt16LE(0x204,10);b.writeUInt32LE(1024,24)
  b.writeUInt32LE(1024+body.length*2,28);b.writeUInt16LE(14,32)
  b.writeUInt16LE(22,62);b.writeUInt32LE(4096,64);b.writeUInt32LE(body.length,76)
  b.writeUInt16LE(93,152);b.writeUInt32LE(21,422)
  b.write(body+'不应读取',1024,'utf16le')
  table[0]=2;table.writeUInt32LE(16,1);table.writeUInt32LE(body.length,9);table.writeUInt32LE(1024,15)
  return ole({WordDocument:b,'1Table':table})
}
function xlsFixture(encrypted=false){
  // Real BIFF8 record encoding in a compound file. Shared Chinese characters
  // cross a CONTINUE boundary. Formula cache is numeric, never evaluated.
  const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b}
  const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
  const num=n=>{const b=Buffer.alloc(8);b.writeDoubleLE(n);return b}
  const rec=(id,...args)=>{
    const body=Buffer.concat(args)
    return Buffer.concat([u16(id),u16(body.length),body])
  }
  const start=type=>rec(0x809,u16(0x600),u16(type),u16(0xdbb),u16(1997),u32(0x41),u32(6))
  const end=rec(10)
  const str=s=>Buffer.from(s,'utf16le')
  const head=pos=>Buffer.concat([start(5),...(encrypted?[rec(0x2f)]:[]),
    rec(0x85,u32(pos),u16(0),Buffer.from([2,1]),str('统计')),
    rec(0xfc,u32(1),u32(1),u16(4),Buffer.of(1),str('合成')),rec(0x3c,Buffer.of(1),str('表格')),end])
  const sheet=Buffer.concat([start(16),
    rec(0xfd,u16(0),u16(0),u16(0),u32(0)),
    rec(0x203,u16(1),u16(0),u16(0),num(7.5)),
    rec(0x27e,u16(1),u16(1),u16(0),u32(52*4+2)),
    rec(6,u16(2),u16(0),u16(0),num(59.5),u16(0),u32(0),u16(0)),end])
  const workbook=Buffer.alloc(4096)
  Buffer.concat([head(head(0).length),sheet]).copy(workbook)
  return ole({Workbook:workbook})
}
test('phone reads legacy CFB Word, BIFF8 and XML sheets, slides and CSV into the pure chat model input',async()=>{
  const modern=req=>makeOffice(req).bytes
  const cases=[
    ['旧文档.doc',docFixture(),/风铃验收\n第二段/],
    ['表格.XLS',xlsFixture(),/\[统计\]\n1\t合成表格\n2\t7.5\t52\n3\t59.5/],
    ['文档.docx',modern({file_path:'in.docx',paragraphs:['雪松测试']}),/雪松测试/],
    ['明细.xlsx',modern({file_path:'in.xlsx',rows:[['标题','数量'],['西瓜',12.5]]}),/2\t西瓜\t12.5/],
    ['示例.pptx',modern({file_path:'in.pptx',slides:[{title:'起点',bullets:['甲']},{title:'终点',bullets:['乙']}]}),/\[Slide 1 \/ 2\]\n起点\n甲\n\[Slide 2 \/ 2\]\n终点\n乙/],
    ['汇总.csv',Buffer.from('名称,数量\n苹果,17'),'苹果,17','text']
  ]
  for(const [name,bytes,match,kind] of cases){
    const media=await upload(name,bytes,kind)
    if(typeof match==='string')assert(media.text.includes(match))
    else assert.match(media.text,match)
    assert(!media.text.includes('不应读取'))
    const prompt='请核对附件',requests=[]
    await runAgent({chatOnly:true,mode:'read',project:'synthetic',prompt,
      turns:[{prompt,items:[]}],mediaInput:[media],controller:new AbortController(),
      provider:'openai',model:'gpt-6.2-astra',key:'sk-'+'Q'.repeat(40),effort:'high',emit:()=>{},
      request:async(_url,{body})=>{
        requests.push(JSON.parse(body))
        const output=[{type:'message',role:'assistant',content:[{type:'output_text',text:'synthetic'}]}]
        return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
      }})
    assert.equal(requests.length,1)
    assert.equal(requests[0].tools?.length||0,0)
    const sent=requests[0].input.flatMap(i=>i.content||[]).map(i=>i.text||i).join('\n')
    assert(sent.includes(media.text.trim()),name)
    assert(!sent.includes('不应读取'))
  }
})
test('untrusted workbook fails closed on corruption, encryption, disguised format, duplicate scope and abort',async()=>{
  const book=Buffer.from(makeOffice({file_path:'test.xlsx',rows:[['visible']]}).bytes)
  for(const [name,data] of [['a.xls',xlsFixture(true)],['x.xls',book],['f.doc',xlsFixture()],['a.xlsx',docFixture()],['b.pptx',book],['x.xlsx',book.subarray(0,240)]])
    await assert.rejects(upload(name,data),/unreadable/)
  const u=new PhoneUploads(),[entry]=pieces('x.xlsx','document',book)
  await assert.rejects(u.add({...entry,pdfScope:'all'}))
  const pending=u.add(entry)
  u.cancel(entry)
  assert.deepEqual(await pending,{issue:'unreadable'})
  assert.equal(u.file,null)
})
test('phone workbook uses visible data and cached formula values only and never resolves a remote worksheet',async()=>{
  const parts=unzipSync(makeOffice({file_path:'sample.xlsx',rows:[['公开',3],['隐藏行',6]]}).bytes)
  const key='xl/worksheets/sheet1.xml',rels='xl/_rels/workbook.xml.rels'
  const sheet=strFromU8(parts[key]).replace('<row r="2">','<row r="2" hidden="1">')
    .replace('<v>3</v>','<f>1+2</f><v>3</v>')
  parts[key]=strToU8(sheet)
  parts['xl/vbaProject.bin']=strToU8('IGNORED-MACRO')
  assert.equal((await upload('示例.xlsx',zipSync(parts))).text,'[Data]\n1\t公开\t3')
  for(const xml of [sheet.replace('r="A1"','r="ZZ1"'),sheet.replace('公开','Bearer '+'v'.repeat(28)),
    sheet.replace('<worksheet','<!DOCTYPE worksheet><worksheet')]){
    await assert.rejects(upload('表格.xlsx',zipSync({...parts,[key]:strToU8(xml)})),/unreadable/)
  }
  parts[rels]=strToU8(strFromU8(parts[rels]).replace('Target="','TargetMode="External" Target="'))
  await assert.rejects(upload('表格.xlsx',zipSync(parts)),/unreadable/)
})
