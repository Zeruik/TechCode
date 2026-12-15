// node tools/verify-form-ui.mjs [msedge|chrome|chromium]
// Isolated, offline simulation. No URL, account, user profile or file input is accepted from the CLI.
import {chromium} from 'playwright-core'
import {MailRehearsal} from './rehearse-mail.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const channel=process.argv[2]||'msedge'
assert(['msedge','chrome','chromium'].includes(channel))
const browser=await chromium.launch({channel,headless:true,chromiumSandbox:true})
const root=mkdtempSync(join(tmpdir(),'synthetic-mail-'))
const start=()=>new MailRehearsal(join(root,'ledger.sqlite'),join(root,'receipt.sqlite'))
let lab=start()
const html=`<!doctype html><html lang="zh"><meta charset=utf-8>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">
<title>合成草稿核对</title>
<h1>本地演练 · 无外发</h1>
<form autocomplete="off">
  <p><label>收件人 <input name="to" type="email"></label></p>
  <p><label>抄送 <input name="cc" type="email"></label></p>
  <p><label>密送 <input name="bcc" type="email"></label></p>
  <p><label>主题 <input name="subject"></label></p>
  <p><label>正文 <textarea name="body"></textarea></label></p>
  <p><label>附件 <input name="files" type="file" multiple></label></p>
  <button type="button">核对内容</button>
  <pre id="review"></pre><button type="button" disabled>确认本版</button>
  <button type="button" disabled>模拟提交</button>
  <button type="button">只读核验</button>
  <p role="status"></p>
</form></html>`
try{
  const ctx=await browser.newContext({offline:true,serviceWorkers:'block',permissions:[]})
  let requests=0
  await ctx.route('**/*',route=>{requests++;return route.abort()})
  const page=await ctx.newPage()
  await page.setContent(html)
  page.setDefaultTimeout(4000)
  const expected={to:['robot@example.invalid'],cc:[],bcc:[],subject:'实验记录',body:'第 12 组\n仅供本地核验',files:[{name:'资料.txt',bytes:Buffer.from('abc')}]}
  const scope={device:'lab-1',session:'offline',tab:'1',draft:'draft-1',revision:1,grant:'test-1'}
  const readback=async()=>{
    const values=await page.locator('form').evaluate(async form=>{
      const data=new FormData(form)
      const receivers=name=>data.get(name)?[data.get(name)]:[]
      const files=[]
      for(const file of data.getAll('files')){
        if(file.size>65536)throw Error('fixture too large')
        files.push({name:file.name,bytes:[...new Uint8Array(await file.arrayBuffer())]})
      }
      return {to:receivers('to'),cc:receivers('cc'),bcc:receivers('bcc'),subject:data.get('subject'),body:data.get('body'),files}
    })
    for(const file of values.files)file.bytes=Buffer.from(file.bytes)
    return values
  }
  let view,failAt=''
  const button=name=>page.getByRole('button',{name,exact:true})
  const status=page.getByRole('status')
  const enable=async(name,enabled)=>button(name).evaluate((btn,on)=>{btn.disabled=!on},enabled)
  // Handle exactly one real button activation. A rejected transition clears both action buttons.
  async function tap(name){
    await page.evaluate(()=>{document.onclick=e=>{if(e.isTrusted)window.tapped=e.target.textContent};window.tapped=null})
    await button(name).click()
    assert.equal(await page.evaluate(()=>window.tapped),name)
    await enable('确认本版',false)
    await enable('模拟提交',false)
    let state
    try{
      if(name==='核对内容'){
        view=lab.review(scope,expected,await readback())
        await page.locator('#review').evaluate((el,f)=>{el.textContent=JSON.stringify(f,null,2)},view.form)
        await enable('确认本版',true)
        state='review'
      }else if(name==='确认本版'){
        const displayed=JSON.parse(await page.locator('#review').textContent())
        lab.approve(scope,{...view,form:displayed},await readback())
        await enable('模拟提交',true)
        state='confirmed'
      }else if(name==='模拟提交'){
        state=lab.exercise(scope,view,await readback(),failAt).state
      }else if(name==='只读核验')state=lab.lookup(scope).state
    }catch(e){state=e.message}
    await status.evaluate((el,s)=>{el.textContent=s},state)
    return status.textContent()
  }
  const attach=async bytes=>page.getByLabel('附件').setInputFiles({name:'资料.txt',mimeType:'text/plain',buffer:Buffer.from(bytes)})
  const recipient=page.getByLabel('收件人')
  await recipient.fill(expected.to[0])
  await page.getByLabel('主题').fill(expected.subject)
  await page.getByLabel('正文').fill(expected.body)
  await attach('abc')
  const prepare=async()=>{
    assert.equal(await tap('核对内容'),'review')
    assert.equal(await tap('确认本版'),'confirmed')
  }
  await prepare()
  await recipient.fill('switch@example.invalid')
  assert.equal(await tap('模拟提交'),'review changed')
  assert.equal(await tap('只读核验'),'draft')
  await recipient.fill(expected.to[0])
  await prepare()
  await attach('abx')
  assert.equal(await tap('模拟提交'),'review changed')
  assert.equal(await tap('只读核验'),'draft')
  await attach('abc')
  await prepare()
  failAt='after'
  assert.equal(await tap('模拟提交'),'reply lost')
  lab.close()
  lab=start()
  assert.equal(await tap('只读核验'),'verified')
  assert.equal(await tap('核对内容'),'check previous attempt first')
  assert(await button('模拟提交').isDisabled())
  assert.equal(requests,0)
  console.log(JSON.stringify({channel,version:browser.version(),requests,changedRecipient:'blocked',sameSizeAttachment:'blocked',onRestart:'verified',duplicate:'blocked'}))
}finally{
  await browser.close()
  lab.close()
  rmSync(root,{recursive:true,force:true})
}
