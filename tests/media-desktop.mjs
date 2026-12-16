// A disposable Electron profile, synthetic paste events and a mocked Responses API.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/media-')),project=path.join(base,'Project')
fs.mkdirSync(project)
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false})
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
const w=await app.firstWindow(),errors=[]
await (await app.browserWindow(w)).evaluate(x=>x.webContents.setBackgroundThrottling(false))
await w.emulateMedia({reducedMotion:'reduce'})
w.setDefaultTimeout(12000)
w.on('pageerror',e=>errors.push(e.message))
async function call(op,args){
  const result=await w.evaluate(([op,args])=>window.desktop.call(op,args),[op,args])
  assert.ok(!result.error,result.error)
  return result.value
}
async function wait(predicate){
  for(let i=0;i<180;i++){
    const s=await call('init')
    if(predicate(s))return s
    if(last(s)?.status==='error')throw Error(last(s).error)
    await w.waitForTimeout(60)
  }
  throw Error('Timed out: '+predicate)
}
const last=s=>s.current?.turns.at(-1)
const done=prompt=>wait(s=>last(s)?.prompt===prompt&&last(s).status==='done'&&!s.pool.length)
const button=name=>w.getByRole('button',{name,exact:true})

import {zipSync,strToU8} from 'fflate'
import {capture} from './capture.mjs'
const doc=name=>path.join(project,name)
const docx='sample.docx',xlsx='sample.xlsx'
const pack=(name,entries)=>fs.writeFileSync(doc(name),zipSync(Object.fromEntries(Object.entries(entries).map(([k,v])=>[k,strToU8(v)]))))
pack(docx,{'word/document.xml':'<w:document xmlns:w="urn:w"><w:body><w:p><w:r><w:t>Word private text</w:t></w:r></w:p></w:body></w:document>'})
pack(xlsx,{
  'xl/workbook.xml':'<workbook xmlns:r="urn:r"><sheets><sheet name="Data" r:id="s1"/><sheet name="Hidden" state="hidden" r:id="s2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="s1" Target="worksheets/sheet1.xml"/><Relationship Id="s2" Target="worksheets/sheet2.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml':'<worksheet><row r="2"><c r="B2"><f>40+2</f><v>42</v></c></row></worksheet>',
  'xl/worksheets/sheet2.xml':'<worksheet><row r="1"><c r="A1"><v>hiddenMarker</v></c></row></worksheet>'
})
const slides='ordered.pptx'
pack(slides,{
  'ppt/presentation.xml':'<p:presentation xmlns:p="p" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId r:id="b"/><p:sldId r:id="a"/></p:sldIdLst></p:presentation>',
  'ppt/_rels/presentation.xml.rels':'<Relationships><Relationship Id="b" Target="slides/extra.xml"/><Relationship Id="a" Target="slides/slide1.xml"/></Relationships>',
  'ppt/slides/extra.xml':'<s><p><t>First marker</t></p></s>',
  'ppt/slides/slide1.xml':'<s><p><t>Last marker</t></p></s>'
})
fs.writeFileSync(doc('sample.svg'),'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 50"><rect width="300" height="50" fill="blue"/></svg>')
const draft=w.locator('.composer'),area=w.getByLabel('输入任务')
const paste=text=>area.evaluate((el,text)=>{
  const data=new DataTransfer()
  if(text)data.setData('text/plain',text)
  else{
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=20
    canvas.getContext('2d').fillRect(0,0,20,20)
    data.items.add(new File([Uint8Array.fromBase64(canvas.toDataURL().split(',')[1])],'photo.png',{type:'image/png'}))
  }
  return !el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
},text)
const posted=()=>app.evaluate(()=>globalThis.payloads)
try{
  await draft.waitFor()
  await app.evaluate(({net,clipboard,shell})=>{
    globalThis.payloads=[]
    clipboard.writeText=text=>{globalThis.copied=text}
    shell.openExternal=async url=>{globalThis.site=url}
    net.fetch=async(url,opts)=>{
      if(String(url)==='https://api.openai.com/v1/models')return Response.json({data:[{id:'gpt-6.2-astra'}]})
      if(String(url)!=='https://api.openai.com/v1/responses')throw Error('Unexpected request')
      globalThis.payloads.push(opts.body)
      const ticks=String.fromCharCode(96).repeat(3)
      const text=['[SVG](sample.svg)','[视频](sample.webm)','[Word](sample.docx)','$$x^2$$',ticks+'js','const a = 1',ticks].join('\n')
      const args=globalThis.office?.shift()
      const output=args?[{type:'function_call',name:'CreateOffice',arguments:JSON.stringify(args),call_id:crypto.randomUUID()}]:
        [{type:'message',content:[{type:'output_text',text}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
    }
  })
  await call('save',{id:'openai',model:'gpt-6.2-astra',key:'sk-'+'A'.repeat(40),use:true,remember:false})
  await call('check',{id:'openai'})
  await w.reload()
  await button('添加附件').click()
  await button('在线应用').click()
  await button('Canva').click()
  assert.equal(await app.evaluate(()=>globalThis.site),'https://www.canva.com/')
  assert.equal(await paste('😃'.repeat(5000)),false)
  assert(await paste('sk-'+'x'.repeat(50)))
  assert.equal(await draft.locator('.mediaChip').count(),0)
  const long='中'.repeat(5001)
  assert(await paste(long))
  await draft.locator('.mediaChip').first().waitFor()
  await draft.locator('.mediaChip button').last().click()
  assert(await paste(long))
  assert(await paste(''))
  await button('photo.png').waitFor()
  await draft.locator('input[type=file]').setInputFiles([doc(slides)])
  await button(slides).click()
  assert.match(await w.locator('.mediaDialog pre').innerText(),/First marker[\s\S]+Last marker/)
  await w.keyboard.press('Escape')
  await draft.getByRole('button',{name:'移除 '+slides,exact:true}).click()
  const opaque=Buffer.from([80,75,3,4,255,0,128,37])
  fs.writeFileSync(doc('board.epro'),opaque)
  await draft.locator('input[type=file]').setInputFiles([doc(docx),doc(xlsx),doc('board.epro')])
  await button('board.epro').click()
  await w.getByText(/发送后保存到本机会话/).waitFor()
  await w.keyboard.press('Escape')
  await button(xlsx).click()
  assert.equal(await w.locator('.mediaDialog pre').textContent(),'[Data]\n2\t\t42')
  await w.keyboard.press('Escape')
  assert.equal((await posted()).length,0)
  await capture(app,w,'attachments')
  await area.fill('Review the files')
  await button('发送').click()
  const s=await done('Review the files')
  const first=(await posted())[0]
  assert(first.includes(long)&&first.includes('Word private text')&&first.includes('2\\t\\t42')&&!first.includes('hiddenMarker'))
  assert(first.includes('input_image')&&first.includes('data:image/jpeg;base64,'))
  assert(!first.includes(JSON.stringify(doc(xlsx)).slice(1,-1)))
  assert.equal(last(s).media.length,5)
  assert(!first.includes(opaque.toString('base64')))
  assert.equal(await draft.locator('.mediaChip').count(),0)
  await w.reload()
  await button('board.epro').click()
  await w.getByText(/已保存到本机会话/).waitFor()
  await button('保存到项目').click()
  const stored=w.locator('.mediaDialog [role=status]')
  await stored.waitFor()
  assert.deepEqual(fs.readFileSync(path.join(project,await stored.innerText())),opaque)
  await w.keyboard.press('Escape')
  const thumb=w.locator('article .historyPhoto img').first()
  await thumb.waitFor()
  assert(await thumb.evaluate(i=>i.complete&&i.naturalWidth>0&&i.naturalWidth<=400))
  assert((await w.evaluate(()=>window.desktop.call('mediaThumb',{chat:'wrong',turn:'wrong',id:'wrong'}))).error)
  await button('photo.png').click()
  assert(await w.locator('.mediaDialog img').evaluate(x=>x.src.startsWith('data:image/jpeg;base64,')))
  await button('重新添加').click()
  await draft.getByRole('button',{name:/^移除/}).click()
  await button('复制公式').click()
  await w.locator('.snippet [data-copy]').filter({hasText:'已复制'}).waitFor()
  assert.equal(await app.evaluate(()=>globalThis.copied),'x^2')
  await capture(app,w,'formulas')
  const snip=w.locator('.snippet').last()
  await snip.locator('[aria-expanded=true]').click()
  assert(!await snip.locator('pre').isVisible())
  // Synthetic three-colour 64×32 VP8. Recording a hidden canvas during the
  // test can give a header without any frames if Chromium skips painting.
  const clip=Buffer.from(
    'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAAIOEU2bdLlNu4tTq4QVSalmU6yBbk27i1Or'+
    'hBZUrmtTrIGTTbuLU6uEH0O2dVOsgdRNu4xTq4QcU7trU6yCAfzsrgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'+
    'AAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBEiYRDlzwITYCGQ2hyb21lV0GGQ2hyb21lFlSua7yuuteBAXPFhycoE1cAD4aD'+
    'gQFV7oEBhoVWX1ZQOOCdsIFAuoEgU8CBAVWwkFWxgQFVuYECVbqBDVW7gQEfQ7Z1AQAAAAAAARzngQCg8aHCgQAAAHADAJ0B'+
    'KkAAIAAABwiFhYiZhIgBJBATrVAfwB/QEDwkzNNdPQD+/uu8v/lPY4r6P/Kfv/+T3Z40pol/+TgAdaGqpqjugQGlo5ACAJ0B'+
    'KkAAIAAABwiFhYiZhIgBJBAANoPH4jRMAP7/uoMAoNKhsYEAlgARAgAAEAkgAMAA2r+gYAECDhwA/v+neT//ye7PGlNEv/ye'+
    '7/86+a6ji6m9RAB1oZmml+6BAaWS0QEAABAJIADAAMLBf6AARCAA+4EAoNChr4EBLgARAgAAEAkgAMAA2r+gYADR43wA/vuw'+
    'K/+/EFOKSp/9+Iv/5Yfj+pPP/lYgdaGZppfugQGlktEBAAAQCSAAwADCwX+gAEQgAPuBlhxTu2uNu4uzgQC3hveBAfGB1A==','base64')
  fs.writeFileSync(doc('sample.webm'),clip)
  await w.locator('span.docRef[title="sample.webm"]').click()
  await w.waitForFunction(()=>document.querySelector('.documents video')?.videoWidth===64)
  await w.locator('span.docRef[title="sample.svg"]').click()
  await w.waitForFunction(()=>[...document.querySelectorAll('img')].some(el=>el.alt==='sample.svg'&&el.naturalWidth>0))
  await w.locator('span.docRef[title="sample.docx"]').click()
  await w.getByText('Word private text',{exact:true}).first().waitFor()
  await area.fill('Continue')
  await button('发送').click()
  await done('Continue')
  const next=(await posted()).at(-1)
  assert(!next.includes('input_image')&&!next.includes(long)&&!next.includes('Word private text'))
  await app.evaluate(()=>{globalThis.office=[
    {file_path:'result.docx',paragraphs:['# 正文 <花> & 草','Hello']},
    {file_path:'result.xlsx',rows:[['序号','花'],['003',42],['=1+1','']]}
  ]})
  await area.fill('Create documents')
  await button('发送').click()
  for(const name of ['result.docx','result.xlsx']){
    const pending=await wait(s=>s.pending?.[0]?.summary===name)
    assert(pending.pending[0].patch.after.includes('花'))
    assert(!fs.existsSync(doc(name)))
    await button('允许一次').click()
  }
  await done('Create documents')
  await button('result.docx').click()
  await w.getByText('正文 <花> & 草',{exact:true}).first().waitFor()
  await button('result.xlsx').click()
  for(const label of ['003','42','=1+1'])await w.getByText(label,{exact:true}).first().waitFor()
  // Synthetic silent Opus has audio but no picture, just like a video
  // container with a missing video decoder. Also cover broken input.
  const silence=Buffer.from(
    'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAAEiEU2bdLlNu4tTq4QVSalmU6yBbk27i1Or'+
    'hBZUrmtTrIGTTbuLU6uEH0O2dVOsgddNu4xTq4QcU7trU6yCARDsrgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'+
    'AAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBEiYRC7KsCTYCGQ2hyb21lV0GGQ2hyb21lFlSua7+uvdeBAXPFh8RbsdaKMmSD'+
    'gQKGhkFfT1BVU2Oik09wdXNIZWFkAQIAAIC7AAAAAADhjbWERzuAAJ+BAmJkgSAfQ7Z1AQAAAAAAAC3ngQCjjIEAAID/A//+'+
    '//7//qOMgQA6gP8D//7//v/+o4yBAHaA/wP//v/+//4cU7trjbuLs4EAt4b3gQHxgdc=','base64')
  for(const [name,data] of [['without-picture.webm',silence],['truncated.webm',clip.subarray(0,36)]]){
    fs.writeFileSync(doc(name),data)
    await draft.locator('input[type=file]').setInputFiles(doc(name))
    await draft.getByRole('button',{name,exact:true}).click()
    const pane=w.locator('.clipPane')
    await pane.getByText('当前播放器无法解码此视频。',{exact:false}).waitFor()
    assert.equal(await pane.getByRole('button',{name:'将当前画面加入草稿'}).count(),0)
    assert.equal(await pane.locator('video,.clipEdits').count(),0)
    assert.deepEqual(fs.readFileSync(doc(name)),data)
    await pane.getByRole('button',{name:'关闭视频'}).click()
    await draft.locator('.mediaChip button').last().click()
  }
  await draft.locator('input[type=file]').setInputFiles(doc('sample.webm'))
  await draft.getByRole('button',{name:'sample.webm',exact:true}).click()
  await w.getByRole('button',{name:'将当前画面加入草稿'}).click()
  await draft.getByText(/sample.webm-.*s.jpg/).first().waitFor()
  const large=path.join(base,'large.clip')
  fs.writeFileSync(large,Buffer.alloc(9*1024*1024,143))
  await app.evaluate(({dialog},name)=>{dialog.showOpenDialog=async()=>({filePaths:[name]})},large)
  await button('添加附件').click()
  await button('引用本机文件').click()
  await draft.getByText('large.clip',{exact:true}).waitFor()
  const imported=fs.readdirSync(path.join(project,'attachments')).find(name=>name.startsWith('import-'))
  assert.deepEqual(fs.readFileSync(path.join(project,'attachments',imported,'large.clip')),fs.readFileSync(large))


  await call('new')
  await call('select',{id:'openai',model:'gpt-text-only'})
  await w.reload()
  await draft.waitFor()
  assert(await paste(''))
  await draft.getByText(/未启用图片输入/).waitFor()
  await area.fill('Read photo')
  await button('发送').click()
  await w.locator('.toast').filter({hasText:'未启用图片输入'}).waitFor()
  assert.equal((await posted()).length,5)
  await button('photo.png').waitFor()
  assert.deepEqual(errors,[])
  console.log('Media passed · mock models, isolated profile')
}finally{await app.close();fs.rmSync(base,{recursive:true,force:true,maxRetries:5,retryDelay:150})}
