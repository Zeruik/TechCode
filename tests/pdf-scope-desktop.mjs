// Real Electron input and loopback provider. Synthetic PDF, disposable profile.
import {_electron} from 'playwright-core'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import {Store} from '../src/store.mjs'

function makePdf(tokens,{chinese=false}={}){
  const cid='<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /DW 1000 >>'
  const objects=['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count '+tokens.length+' /Kids ['+tokens.map((_,n)=>4+2*n+' 0 R').join(' ')+'] >>',
    chinese?'<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts ['+cid+'] >>':
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  for(const token of tokens){
    const literal=chinese?'<'+Buffer.from(token,'utf16le').swap16().toString('hex')+'>':'('+token+')'
    const page=objects.length+1,body='BT /F 16 Tf 20 180 Td '+literal+' Tj ET\n'
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 260] /Resources << /Font << /F 3 0 R >> >> /Contents '+(page+1)+' 0 R >>',
      '<< /Length '+body.length+' >>\nstream\n'+body+'endstream')
  }
  let data='%PDF-1.4\n'
  const offsets=['0000000000 65535 f ']
  for(const [i,obj] of objects.entries()){
    offsets.push(String(data.length).padStart(10,'0')+' 00000 n ')
    data+=i+1+' 0 obj\n'+obj+'\nendobj\n'
  }
  return Buffer.from(data+'xref\n0 '+offsets.length+'\n'+offsets.join('\n')+'\ntrailer\n<< /Root 1 0 R /Size '+offsets.length+' >>\nstartxref\n'+data.length+'\n%%EOF\n')
}
const before=process.argv.includes('--before')
const appDir=path.resolve(process.env.TECHCODE_QA_PDF_APP||'build/app')
const report={version:JSON.parse(fs.readFileSync(path.join(appDir,'package.json'))).version,
  main:createHash('sha256').update(fs.readFileSync(path.join(appDir,'main.mjs'))).digest('hex'),observed:[]}
const stamps=['ORCHARD-9841','CYPRESS-3612','ACACIA-9172']
const base=fs.mkdtempSync(path.resolve('qa/pdf-pages-')),project=path.join(base,'Project')
fs.mkdirSync(project)
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false,theme:'light'})
const file=path.join(base,'资料A.pdf')
fs.writeFileSync(file,makePdf(stamps))
const model='localtest/pdf',bodies=[]
let failNext=false
const server=http.createServer(async(req,res)=>{
  let bytes=[]
  for await(const b of req)bytes.push(b)
  const body=Buffer.concat(bytes).toString()
  assert(!req.headers.authorization)
  const catalog=req.url.endsWith('/models')
  if(!catalog)bodies.push(body)
  if(!catalog&&failNext){failNext=false;res.writeHead(503);res.end();return}
  res.setHeader('content-type','application/json')
  res.end(JSON.stringify(catalog?{data:[{id:model}]}:
    {choices:[{message:{content:'REPLY-'+bodies.length},finish_reason:'stop'}]}))
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
let app,w
try{
  app=await _electron.launch({executablePath:createRequire(import.meta.url)('electron'),args:[appDir,'--start-hidden'],
    env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',HOME:base,USERPROFILE:base,APPDATA:base,LOCALAPPDATA:base}})
  w=await app.firstWindow()
  const win=await app.browserWindow(w)
  async function capture(name){
    await win.evaluate(x=>x.webContents.invalidate())
    await w.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
    if(name==='selected-text')await w.screenshot({path:path.join(base,name+'.png'),timeout:30000,animations:'disabled'})
    else{
      const png=await win.evaluate(async x=>(await x.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'))
      if(png)fs.writeFileSync(path.join(base,name+'.png'),Buffer.from(png,'base64'))
    }
  }
  await win.evaluate(x=>x.webContents.setBackgroundThrottling(false))
  w.setDefaultTimeout(8500)
  const click=name=>w.getByRole('button',{name,exact:true}).last().click()
  await click('模型连接')
  await w.getByRole('tab',{name:/本地模型/}).click()
  await w.getByLabel('接口类型').selectOption('compatible')
  await w.getByLabel('接口地址').fill('http://127.0.0.1:'+server.address().port+'/api/v1')
  await click('刷新列表')
  await w.getByLabel('模型名称').selectOption(model)
  await w.getByLabel('上下文上限').fill('16384')
  await click('使用此模型')
  await w.locator('#localUrl').waitFor({state:'hidden'})
  const prompts=['只读附件 PDF 第 2 页','Read only page 2 of the attached PDF.','只读第 2 页。再次强调只读第 2 页。','只读第 2 页，不要看第 1 页和第 3 页。']
  for(const [index,prompt] of prompts.entries()){
    await w.locator('.composer textarea').fill(prompt)
    await w.locator('.composer input[type=file]').setInputFiles(file)
    await w.locator('.composer .mediaChip').first().waitFor()
    if(!before){
      if(index===0){
        await click('发送')
        await w.getByRole('button',{name:'应用页码'}).waitFor()
        assert.equal(bodies.length,0)
        await w.getByLabel('仅这些页').fill('4')
        assert(await w.getByRole('button',{name:'应用页码'}).isDisabled())
      }else await click('设置页码 资料A.pdf')
      await w.getByLabel('仅这些页').fill('2')
      if(index===0){
        const preview=await w.locator('.mediaDialog pre').innerText()
        assert(preview.includes(stamps[1])&&!preview.includes(stamps[0])&&!preview.includes(stamps[2]))
        await capture('selected-text')
      }
      await click('应用页码')
      await w.locator('.composer .mediaChip').filter({hasText:'第 2 页'}).waitFor()
    }
    if(index===1)await capture('before-submit')
    const count=bodies.length
    await click('发送')
    await w.getByText('REPLY-'+(count+1),{exact:true}).waitFor()
    assert.equal(bodies.length,count+1)
    const pages=stamps.flatMap((text,i)=>bodies.at(-1).includes(text)?[i+1]:[])
    report.observed.push({prompt,pages})
    console.log({index,pages})
    if(!before)assert.deepEqual(pages,[2])
  }
  if(before)assert(report.observed.some(r=>r.pages.length>1))
  else{
    const check=(name,expected,tokens=stamps)=>{
      const pages=tokens.flatMap((stamp,i)=>bodies.at(-1).includes(stamp)?[i+1]:[])
      assert.deepEqual(pages,expected)
      report.observed.push({prompt:name,pages})
      console.log(name,pages)
    }
    const composer=w.locator('.composer textarea')
    await w.locator('article .mediaChip').last().getByRole('button',{name:'资料A.pdf',exact:true}).click()
    await click('重新添加')
    await w.locator('.composer .mediaChip').filter({hasText:'第 2 页'}).waitFor()
    await click('设置页码 资料A.pdf')
    assert(await w.getByRole('button',{name:'整份',exact:true}).isDisabled())
    await click('应用页码')
    failNext=true
    await composer.fill('附件重试测试')
    await click('发送')
    const turn=w.locator('article').last()
    await turn.getByRole('button',{name:'重试',exact:true}).waitFor()
    check('历史附件重新添加且模拟断线',[2])
    await turn.getByRole('button',{name:'编辑',exact:true}).click()
    await turn.getByRole('textbox',{name:'编辑原消息'}).fill('改写内容，不再指定页数。')
    const retry=bodies.length+1
    await turn.getByRole('button',{name:'保存并重试'}).click()
    await w.getByText('REPLY-'+retry,{exact:true}).waitFor()
    check('编辑重试',[2])
    const extra=['BIRCH-1064','BRAMBLE-8622','BANYAN-3294'],second=path.join(base,'资料B.pdf')
    fs.writeFileSync(second,makePdf(extra))
    await composer.fill('对照两份资料。')
    await w.locator('.composer input[type=file]').setInputFiles([file,second])
    for(const [name,page] of [['资料A.pdf','2'],['资料B.pdf','1,3']]){
      await click('设置页码 '+name)
      await w.getByLabel('仅这些页').fill(page)
      await click('应用页码')
    }
    await capture('two-documents')
    const both=bodies.length+1
    await click('发送')
    await w.getByText('REPLY-'+both,{exact:true}).waitFor()
    check('并列资料 A',[2])
    check('并列资料 B',[1,3],extra)
    await composer.fill('直接发送选取的范围。')
    await w.locator('.composer input[type=file]').setInputFiles(file)
    await click('设置页码 资料A.pdf')
    await click('整份')
    await click('应用页码')
    const all=bodies.length+1
    await click('发送')
    await w.getByText('REPLY-'+all,{exact:true}).waitFor()
    check('明确整份',[1,2,3])
    // A non-embedded CJK font requires the bundled CMap even without a network.
    const chinese=path.join(base,'测量表.pdf'),lines=['首张仅限本机','水位刻度十二厘米','尾页仅限本机']
    fs.writeFileSync(chinese,makePdf(lines,{chinese:true}))
    await composer.fill('请概括选中页。')
    await w.locator('.composer input[type=file]').setInputFiles(chinese)
    await click('设置页码 测量表.pdf')
    await w.getByLabel('仅这些页').fill('2')
    const text=await w.locator('.mediaDialog pre').innerText()
    assert(text.includes(lines[1])&&!text.includes(lines[0])&&!text.includes(lines[2]))
    await click('应用页码')
    const reading=bodies.length+1
    await click('发送')
    await w.getByText('REPLY-'+reading,{exact:true}).waitFor()
    check('离线中文字符映射',[2],lines)
  }
  await capture('after-submit')
  console.log(path.basename(base),report.version,'OK')
}catch(e){
  if(w)await w.screenshot({path:path.join(base,'error.png')}).catch(()=>{})
  console.log(path.basename(base));throw e
}finally{
  fs.writeFileSync(path.join(base,'report.json'),JSON.stringify(report,null,2))
  if(app)await app.close()
  server.close()
}
