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
function proof(){
  const buildOnly=process.argv.includes('--describe')
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-office-'))
  const out=path.resolve('office-verification')
  if(!buildOnly)fs.mkdirSync(out)
  for(const {pages,...request} of examples){
    const {file_path:name}=request
    const buf=Buffer.from(makeOffice(request).bytes)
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
