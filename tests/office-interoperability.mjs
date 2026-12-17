// Run in a disposable Linux CI environment. Only opens newly generated,
// fixed synthetic inputs. No attachment, user profile or external URL is read.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {pathToFileURL} from 'node:url'
import {unzipSync} from 'fflate'
import {makeOffice} from '../src/create-office.mjs'
import {inspectOffice,previewOffice,renderOffice} from '../src/office-intent.mjs'
import {unpack,repack} from '../src/office-parts.mjs'

const examples=[
  {file_path:'sources.docx',paragraphs:['网页标题：Example Domain，网址：https://example.com/','PDF 第 2 页编号：LINEN-8736'],
    pages:[['Example Domain','https://example.com/','PDF 第 2 页编号','LINEN-8736']]},
  {file_path:'talk.pptx',slides:[
    {title:'资料核对',bullets:['Source A','参考样本']},
    {title:'Calibration',bullets:['第二页','BLUE-CEDAR-7192']},
    {title:'结果复核',bullets:['样本三','Closing remarks']}],
    pages:[['资料核对','Source A'],['Calibration','第二页','BLUE-CEDAR-7192'],['结果复核','Closing remarks']]},
  {file_path:'metrics.xlsx',rows:[['编号','数量'],['A-007',17],['B-003',42]],
    pages:[['编号','数量','A-007','17','B-003','42']]}
]
const contents=buf=>{ // Ignore ZIP timestamps, compare all uncompressed parts.
  const h=createHash('sha256')
  for(const [key,bytes] of Object.entries(unzipSync(buf)).sort(([a],[b])=>a<b?-1:a>b?1:0))
    h.update(JSON.stringify([key,bytes.length])).update(bytes)
  return h.digest('hex')
}
const run=(file,args)=>execFileSync(file,args,{encoding:'utf8',timeout:90000})
const clean=s=>s.normalize('NFKC').replace(/\s+/gu,'')
function quote(){
  const parts=unpack(makeOffice({file_path:'quote.xlsx',rows:[['0002',2,3,5,10,62]]}).bytes)
  const sheet='xl/worksheets/sheet1.xml'
  parts[sheet]=Buffer.from(Buffer.from(parts[sheet]).toString()
    .replace('<v>5</v>','<f>SUM($B$1:C1)</f><v>5</v>')
    .replace('<v>10</v>','<f>D1*2</f><v>10</v>')
    .replace('<v>62</v>','<f>2+20*3</f><v>62</v>'))
  return repack(parts)
}
function revise(raw,type,page,key,before,text){
  const doc=inspectOffice(raw,type,page)
  const item=doc.items.find(row=>row.key===key)
  assert.equal(item?.text,before)
  const plan=previewOffice(doc,{source:doc.view.source,page,key,edit:item.edit,text})
  const result=renderOffice(doc,plan)
  assert.ok(result.verified.verified)
  return result.bytes
}
function* samples(){
  for(const {pages,...request} of examples){
    const name=request.file_path
    const buf=Buffer.from(makeOffice(request).bytes)
    yield {name,buf,pages}
    if(name==='sources.docx'){
      const copy=revise(buf,'docx',1,'p/2','PDF 第 2 页编号：LINEN-8736','PDF 第 2 页编号：GARDEN-3029')
      yield {name:'updated.docx',buf:copy,pages:[['Example Domain','https://example.com/','PDF 第 2 页编号','GARDEN-3029']],exclude:'LINEN-8736'}
    }
    if(name==='talk.pptx'){
      const copy=revise(buf,'pptx',2,'257/2','Calibration','Measurement')
      yield {name:'revised.pptx',buf:copy,pages:[pages[0],['Measurement','第二页','BLUE-CEDAR-7192'],pages[2]],exclude:'Calibration'}
    }
  }
  // The edited sheet must recalculate outside TechCode, without cached results.
  const copy=revise(quote(),'xlsx',1,'cell/B1','2','10')
  yield {name:'recalculated.xlsx',buf:copy,pages:[['0002','10','3','13','26','62']]}
}
function proof(){
  const buildOnly=process.argv.includes('--describe')
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-office-'))
  const out=path.resolve('office-verification')
  if(!buildOnly)fs.mkdirSync(out)
  for(const {pages,name,buf,exclude} of samples()){
    console.log('Uncompressed parts SHA-256',name,contents(buf))
    if(buildOnly)continue
    const input=path.join(work,name),stem=path.parse(name).name
    const pdf=path.join(out,stem+'.pdf')
    fs.writeFileSync(input,buf,{flag:'wx'})
    const profile=pathToFileURL(path.join(work,stem+'-profile')).href
    run('soffice',['-env:UserInstallation='+profile,'--headless','--norestore','--convert-to','pdf','--outdir',out,input])
    assert.ok(fs.statSync(pdf).size>900,'Empty PDF for '+name)
    const pageText=run('pdftotext',['-enc','UTF-8','-layout',pdf,'-']).split('\f')
    while(pageText.length&&!pageText.at(-1).trim())pageText.pop()
    assert.equal(pageText.length,pages.length,'Unexpected page count: '+name)
    pages.forEach((expected,i)=>{
      const text=clean(pageText[i])
      if(exclude)assert.ok(!text.includes(exclude),name+' kept the original text')
      if(name==='recalculated.xlsx')assert.deepEqual(pageText[i].trim().split(/\s+/u),expected)
      let last=0
      for(const label of expected){
        const found=text.indexOf(clean(label),last)
        assert.ok(found>=0,name+' page '+(i+1)+' missing or out of order: '+label)
        last=found+clean(label).length
      }
      if(name.endsWith('.pptx'))assert.equal(text.includes('BLUE-CEDAR-7192'),i===1)
    })
    run('pdftoppm',['-r','96','-png',pdf,path.join(out,stem)])
    console.log(name,pages.length,'page(s), text and order verified.')
  }
}
proof()
